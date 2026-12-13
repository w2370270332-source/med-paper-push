"""Web search collector: Tavily primary (with strict quota cap) + Google News RSS fallback."""

from __future__ import annotations

import html
import re
import urllib.parse
from urllib.parse import urlparse

import feedparser
import httpx

from ..config import env
from ..models import RawItem, TopicConfig

USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
)
TAG_RE = re.compile(r"<[^>]+>")


def _clean_snippet(raw: str) -> str:
    txt = html.unescape(TAG_RE.sub(" ", raw or ""))
    return re.sub(r"\s+", " ", txt).strip()


class WebSearchCollector:
    def __init__(self, max_tavily_calls: int = 10, lookback_hours: int = 36) -> None:
        self.tavily_key = env("TAVILY_API_KEY")
        self.max_tavily_calls = max(0, max_tavily_calls)
        self.lookback_days = max(1, min(7, (lookback_hours + 23) // 24))
        self.tavily_calls_used = 0
        self.quota_exhausted = False

    def collect_for_topic(self, topic: TopicConfig) -> list[RawItem]:
        if topic.kind == "journal" or not topic.search_queries:
            return []

        items: list[RawItem] = []
        for query in topic.search_queries:
            query = query.strip()
            if not query:
                continue
            if self.tavily_key and not self.quota_exhausted and self.tavily_calls_used < self.max_tavily_calls:
                batch = self._search_tavily(topic, query)
                if batch is not None:
                    items.extend(batch)
                    continue
            # Automatic zero-cost fallback via Google News RSS
            items.extend(self._search_google_news_rss(topic, query))
        return items

    def _search_tavily(self, topic: TopicConfig, query: str) -> list[RawItem] | None:
        self.tavily_calls_used += 1
        payload = {
            "api_key": self.tavily_key,
            "query": query,
            "topic": "news",
            "search_depth": "basic",  # Always basic = 1 credit/call
            "days": self.lookback_days,
            "max_results": 6,
            "include_answer": False,
            "include_raw_content": False,
        }
        try:
            with httpx.Client(timeout=20.0) as client:
                resp = client.post("https://api.tavily.com/search", json=payload)
            if resp.status_code in (402, 429, 432, 433):
                print(f"  [TAVILY] 额度已达上限 ({resp.status_code})，自动降级为免费新闻源")
                self.quota_exhausted = True
                return None
            if resp.status_code >= 400:
                print(f"  [TAVILY WARN] {resp.status_code}: {resp.text[:160]}")
                return None
            data = resp.json()
            results = data.get("results") or []
            out: list[RawItem] = []
            for r in results:
                url = (r.get("url") or "").strip()
                title = (r.get("title") or "").strip()
                if not url or not title:
                    continue
                domain = urlparse(url).netloc.replace("www.", "")
                out.append(
                    RawItem(
                        topic_slug=topic.slug,
                        topic_name=topic.name,
                        title=title,
                        url=url,
                        source_name=domain or "Web",
                        snippet=(r.get("content") or "").strip()[:1200],
                        published_at=r.get("published_date") or None,
                    )
                )
            print(f"  [TAVILY #{self.tavily_calls_used}/{self.max_tavily_calls}] {topic.name}: +{len(out)} 条")
            return out
        except Exception as e:
            print(f"  [TAVILY WARN] 请求失败 ({e})，切换免费降级源")
            return None

    def _search_google_news_rss(self, topic: TopicConfig, query: str) -> list[RawItem]:
        is_zh = any("\u4e00" <= ch <= "\u9fff" for ch in query)
        hl = "zh-CN" if is_zh else "en-US"
        gl = "CN" if is_zh else "US"
        ceid = "CN:zh-Hans" if is_zh else "US:en"
        encoded = urllib.parse.quote(f"{query} when:{self.lookback_days}d")
        url = f"https://news.google.com/rss/search?q={encoded}&hl={hl}&gl={gl}&ceid={ceid}"
        try:
            with httpx.Client(timeout=15.0, headers={"User-Agent": USER_AGENT}, follow_redirects=True) as client:
                resp = client.get(url)
            if resp.status_code >= 400:
                return []
            feed = feedparser.parse(resp.text)
            out: list[RawItem] = []
            for entry in feed.entries[:6]:
                link = (getattr(entry, "link", "") or "").strip()
                title = (getattr(entry, "title", "") or "").strip()
                if not link or not title:
                    continue
                src_obj = getattr(entry, "source", None)
                src_name = getattr(src_obj, "title", "") if src_obj else "Google News"
                # Google News titles often end with " - Source Name"
                if src_name and title.endswith(f" - {src_name}"):
                    title = title[: -len(f" - {src_name}")].strip()
                out.append(
                    RawItem(
                        topic_slug=topic.slug,
                        topic_name=topic.name,
                        title=title,
                        url=link,
                        source_name=src_name or "News",
                        snippet=_clean_snippet(getattr(entry, "summary", "") or "")[:600],
                    )
                )
            print(f"  [NEWS-RSS] {topic.name} ({'ZH' if is_zh else 'EN'}): +{len(out)} 条")
            return out
        except Exception as e:
            print(f"  [NEWS-RSS WARN] {topic.name}: {e}")
            return []
