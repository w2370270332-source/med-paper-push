"""URL canonicalization, deduplication, and lightweight article text extraction."""

from __future__ import annotations

import hashlib
import re
from concurrent.futures import ThreadPoolExecutor, as_completed
from difflib import SequenceMatcher
from urllib.parse import parse_qsl, urlencode, urlparse, urlunparse

import httpx
import trafilatura

from .models import RawItem, TopicConfig

TRACKING_PARAMS = {
    "utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content",
    "fbclid", "gclid", "ref", "source", "spm", "from", "isappinstalled",
}

USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
)


def canonicalize_url(url: str) -> str:
    url = (url or "").strip()
    if not url:
        return ""
    try:
        parsed = urlparse(url)
        clean_qs = [
            (k, v)
            for k, v in parse_qsl(parsed.query, keep_blank_values=False)
            if k.lower() not in TRACKING_PARAMS
        ]
        path = parsed.path.rstrip("/") or "/"
        return urlunparse(
            (
                parsed.scheme.lower() or "https",
                parsed.netloc.lower().removeprefix("www."),
                path,
                "",
                urlencode(clean_qs, doseq=True),
                "",
            )
        )
    except Exception:
        return url


def hash_url(url: str) -> str:
    canon = canonicalize_url(url)
    return hashlib.sha256(canon.encode("utf-8")).hexdigest()[:32]


def _norm_title(title: str) -> str:
    return re.sub(r"[\W_]+", "", (title or "").lower())


def deduplicate_and_filter(
    items: list[RawItem],
    seen_hashes: set[str],
    topics_by_slug: dict[str, TopicConfig],
) -> list[RawItem]:
    """Remove seen URLs, near-duplicate titles, and topic-excluded keywords."""
    kept: list[RawItem] = []
    batch_hashes: set[str] = set()
    kept_titles: list[str] = []

    for item in items:
        h = hash_url(item.url)
        item.url_hash = h
        if not h or h in seen_hashes or h in batch_hashes:
            continue

        topic = topics_by_slug.get(item.topic_slug)
        if topic and topic.exclude_keywords:
            haystack = f"{item.title} {item.snippet}".lower()
            if any(ex.strip().lower() in haystack for ex in topic.exclude_keywords if ex.strip()):
                continue

        nt = _norm_title(item.title)
        if nt and any(SequenceMatcher(None, nt, prev).ratio() > 0.86 for prev in kept_titles):
            continue

        batch_hashes.add(h)
        if nt:
            kept_titles.append(nt)
        kept.append(item)

    return kept


def _fetch_one_text(item: RawItem) -> tuple[str, str]:
    """Fetch clean article body text for a single URL; return (url_hash, text)."""
    if item.is_journal or len(item.full_text) >= 400:
        return item.url_hash, item.full_text or item.snippet
    # Skip Google News redirect URLs that block scraping
    if "news.google.com/rss/articles/" in item.url:
        return item.url_hash, item.snippet
    try:
        with httpx.Client(
            timeout=10.0,
            headers={"User-Agent": USER_AGENT, "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8"},
            follow_redirects=True,
        ) as client:
            resp = client.get(item.url)
        if resp.status_code >= 400 or not resp.text:
            return item.url_hash, item.snippet
        extracted = trafilatura.extract(
            resp.text,
            include_comments=False,
            include_tables=False,
            favor_precision=True,
        )
        if extracted and len(extracted.strip()) > len(item.snippet):
            return item.url_hash, extracted.strip()[:3500]
    except Exception:
        pass
    return item.url_hash, item.snippet


def enrich_full_text(items: list[RawItem], max_workers: int = 6) -> None:
    """Concurrently extract article bodies for selected winners only."""
    targets = [it for it in items if not it.is_journal and len(it.full_text) < 400]
    if not targets:
        return
    by_hash = {it.url_hash: it for it in targets}
    with ThreadPoolExecutor(max_workers=max_workers) as pool:
        futures = [pool.submit(_fetch_one_text, it) for it in targets]
        for fut in as_completed(futures):
            try:
                uh, txt = fut.result()
                if uh in by_hash and txt:
                    by_hash[uh].full_text = txt
            except Exception:
                continue
