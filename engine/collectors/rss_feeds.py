"""RSS / Atom feed collector."""

from __future__ import annotations

import calendar
import re
from datetime import datetime, timedelta, timezone

import feedparser
import httpx

from ..models import RawItem, SourceConfig, TopicConfig

USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
)
TAG_RE = re.compile(r"<[^>]+>")


def _strip_html(text: str) -> str:
    cleaned = TAG_RE.sub(" ", text or "")
    return re.sub(r"\s+", " ", cleaned).strip()


def _parse_entry_time(entry: object) -> datetime | None:
    for attr in ("published_parsed", "updated_parsed"):
        val = getattr(entry, attr, None)
        if val:
            try:
                return datetime.fromtimestamp(calendar.timegm(val), tz=timezone.utc)
            except Exception:
                continue
    return None


def collect_rss_sources(
    sources: list[SourceConfig],
    topics_by_slug: dict[str, TopicConfig],
    lookback_hours: int = 48,
    max_per_source: int = 8,
) -> tuple[list[RawItem], dict[str, str | None]]:
    """Fetch all enabled RSS/Atom sources; returns (items, source_id -> error_or_None)."""
    cutoff = datetime.now(timezone.utc) - timedelta(hours=max(lookback_hours, 24))
    all_items: list[RawItem] = []
    status_map: dict[str, str | None] = {}

    with httpx.Client(
        timeout=15.0,
        headers={"User-Agent": USER_AGENT, "Accept": "application/rss+xml, application/atom+xml, application/xml, text/xml, */*"},
        follow_redirects=True,
    ) as client:
        for src in sources:
            if src.source_type != "rss" or not src.url:
                continue
            topic = topics_by_slug.get(src.topic_slug)
            if not topic:
                continue
            try:
                resp = client.get(src.url)
                if resp.status_code >= 400:
                    err = f"HTTP {resp.status_code}"
                    print(f"  [RSS WARN] {src.name}: {err}")
                    status_map[src.id] = err
                    continue
                feed = feedparser.parse(resp.text)
                picked = 0
                for entry in feed.entries[:25]:
                    if picked >= max_per_source:
                        break
                    link = (getattr(entry, "link", "") or "").strip()
                    title = _strip_html(getattr(entry, "title", "") or "")
                    if not link or not title:
                        continue
                    pub_dt = _parse_entry_time(entry)
                    if pub_dt and pub_dt < cutoff:
                        continue
                    summary_raw = getattr(entry, "summary", "") or getattr(entry, "description", "") or ""
                    if not summary_raw and getattr(entry, "content", None):
                        summary_raw = entry.content[0].get("value", "")
                    all_items.append(
                        RawItem(
                            topic_slug=topic.slug,
                            topic_name=topic.name,
                            title=title,
                            url=link,
                            source_name=src.name,
                            snippet=_strip_html(summary_raw)[:1200],
                            published_at=pub_dt.isoformat() if pub_dt else None,
                        )
                    )
                    picked += 1
                print(f"  [RSS] {src.name}: +{picked} 条")
                status_map[src.id] = None
            except Exception as e:
                err = str(e)[:180]
                print(f"  [RSS WARN] {src.name}: {err}")
                status_map[src.id] = err

    return all_items, status_map
