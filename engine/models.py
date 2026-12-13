"""Core data structures for Daily Briefing v2."""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any


@dataclass
class SettingsConfig:
    site_title: str = "Daily Briefing"
    recipient_email: str = ""
    push_enabled: bool = False
    push_frequency: str = "daily"  # daily | weekdays | weekly
    push_time: str = "08:00"
    push_days: list[str] = field(default_factory=lambda: ["1", "2", "3", "4", "5"])
    max_items_per_edition: int = 10
    summary_style: str = "balanced"  # concise | balanced | deep
    lookback_hours: int = 36
    max_tavily_calls: int = 10
    web_url: str = ""


@dataclass
class TopicConfig:
    id: str
    slug: str
    name: str
    kind: str = "general"  # general | journal
    accent_color: str = "#3B5BDB"
    description: str = ""
    search_queries: list[str] = field(default_factory=list)
    keywords: list[str] = field(default_factory=list)
    exclude_keywords: list[str] = field(default_factory=list)
    journals: list[str] = field(default_factory=list)
    max_items: int = 3
    sort_order: int = 0
    enabled: bool = True


@dataclass
class SourceConfig:
    id: str
    topic_id: str | None
    topic_slug: str
    name: str
    source_type: str = "rss"  # rss | web | pubmed
    url: str = ""
    language: str = "en"
    enabled: bool = True


@dataclass
class RawItem:
    topic_slug: str
    topic_name: str
    title: str
    url: str
    source_name: str
    snippet: str = ""
    full_text: str = ""
    published_at: str | None = None
    is_journal: bool = False
    journal_meta: dict[str, Any] = field(default_factory=dict)
    url_hash: str = ""


@dataclass
class CuratedItem:
    topic_slug: str
    topic_name: str
    accent_color: str
    is_journal: bool
    url: str
    url_hash: str
    title: str
    original_title: str
    source_name: str
    extra_sources: list[dict[str, str]] = field(default_factory=list)
    published_at: str | None = None
    summary: str = ""
    why_it_matters: str = ""
    journal_meta: dict[str, Any] | None = None
    relevance_score: int = 7

    def to_dict(self) -> dict[str, Any]:
        return {
            "topic_slug": self.topic_slug,
            "topic_name": self.topic_name,
            "accent_color": self.accent_color,
            "is_journal": self.is_journal,
            "url": self.url,
            "url_hash": self.url_hash,
            "title": self.title,
            "original_title": self.original_title,
            "source_name": self.source_name,
            "extra_sources": self.extra_sources,
            "published_at": self.published_at,
            "summary": self.summary,
            "why_it_matters": self.why_it_matters,
            "journal_meta": self.journal_meta,
            "relevance_score": self.relevance_score,
        }


@dataclass
class EditionSection:
    topic_slug: str
    topic_name: str
    accent_color: str
    is_journal: bool
    items: list[CuratedItem] = field(default_factory=list)

    def to_dict(self) -> dict[str, Any]:
        return {
            "topic_slug": self.topic_slug,
            "topic_name": self.topic_name,
            "accent_color": self.accent_color,
            "is_journal": self.is_journal,
            "items": [item.to_dict() for item in self.items],
        }


@dataclass
class DigestEdition:
    edition_number: int
    edition_date: str  # YYYY-MM-DD
    title: str
    overview: list[str]
    reading_minutes: int
    sections: list[EditionSection]
    stats: dict[str, Any] = field(default_factory=dict)

    @property
    def item_count(self) -> int:
        return sum(len(s.items) for s in self.sections)

    def to_dict(self) -> dict[str, Any]:
        return {
            "edition_number": self.edition_number,
            "edition_date": self.edition_date,
            "title": self.title,
            "overview": self.overview,
            "reading_minutes": self.reading_minutes,
            "item_count": self.item_count,
            "sections": [s.to_dict() for s in self.sections],
            "stats": self.stats,
        }
