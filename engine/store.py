"""Supabase REST storage layer with graceful offline fallback."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any

import httpx

from .config import default_settings, default_sources, default_topics, env
from .models import DigestEdition, SettingsConfig, SourceConfig, TopicConfig


class DigestStore:
    def __init__(self) -> None:
        self.url = (env("SUPABASE_URL") or env("NEXT_PUBLIC_SUPABASE_URL")).rstrip("/")
        self.key = env("SUPABASE_SERVICE_KEY")
        self.enabled = bool(self.url and self.key)
        self._client = (
            httpx.Client(
                base_url=f"{self.url}/rest/v1",
                headers={
                    "apikey": self.key,
                    "Authorization": f"Bearer {self.key}",
                    "Content-Type": "application/json",
                    "Prefer": "return=representation",
                },
                timeout=25.0,
            )
            if self.enabled
            else None
        )

    def close(self) -> None:
        if self._client:
            self._client.close()

    def _get(self, path: str, params: dict[str, str] | None = None) -> list[dict[str, Any]]:
        if not self._client:
            return []
        try:
            resp = self._client.get(path, params=params)
            if resp.status_code >= 400:
                print(f"  [STORE WARN] GET {path} -> {resp.status_code}: {resp.text[:160]}")
                return []
            data = resp.json()
            return data if isinstance(data, list) else []
        except Exception as e:
            print(f"  [STORE WARN] GET {path} failed: {e}")
            return []

    def _post(self, path: str, payload: Any, extra_headers: dict[str, str] | None = None) -> list[dict[str, Any]]:
        if not self._client:
            return []
        try:
            headers = dict(extra_headers or {})
            resp = self._client.post(path, json=payload, headers=headers)
            if resp.status_code >= 400:
                print(f"  [STORE WARN] POST {path} -> {resp.status_code}: {resp.text[:200]}")
                return []
            data = resp.json()
            return data if isinstance(data, list) else ([data] if isinstance(data, dict) else [])
        except Exception as e:
            print(f"  [STORE WARN] POST {path} failed: {e}")
            return []

    def _patch(self, path: str, params: dict[str, str], payload: dict[str, Any]) -> None:
        if not self._client:
            return
        try:
            resp = self._client.patch(path, params=params, json=payload)
            if resp.status_code >= 400:
                print(f"  [STORE WARN] PATCH {path} -> {resp.status_code}: {resp.text[:160]}")
        except Exception as e:
            print(f"  [STORE WARN] PATCH {path} failed: {e}")

    def load_settings(self) -> SettingsConfig:
        rows = self._get("/digest_settings", {"select": "*", "id": "eq.1"})
        if not rows:
            return default_settings()
        r = rows[0]
        env_cap = int(env("MAX_TAVILY_CALLS", "10"))
        db_cap = int(r.get("max_tavily_calls") or 10)
        return SettingsConfig(
            site_title=r.get("site_title") or "Daily Briefing",
            recipient_email=r.get("recipient_email") or env("EMAIL_RECEIVER"),
            push_enabled=bool(r.get("push_enabled", False)),
            push_frequency=r.get("push_frequency") or "daily",
            push_time=r.get("push_time") or "08:00",
            push_days=list(r.get("push_days") or ["1", "2", "3", "4", "5"]),
            max_items_per_edition=int(r.get("max_items_per_edition") or 10),
            summary_style=r.get("summary_style") or "balanced",
            lookback_hours=int(r.get("lookback_hours") or 36),
            max_tavily_calls=min(db_cap, env_cap),
            web_url=r.get("web_url") or env("NEXT_PUBLIC_SITE_URL") or env("WEB_URL"),
        )

    def load_topics(self) -> list[TopicConfig]:
        rows = self._get(
            "/digest_topics",
            {"select": "*", "enabled": "eq.true", "order": "sort_order.asc"},
        )
        if not rows:
            return default_topics()
        return [
            TopicConfig(
                id=str(r["id"]),
                slug=r["slug"],
                name=r["name"],
                kind=r.get("kind") or "general",
                accent_color=r.get("accent_color") or "#3B5BDB",
                description=r.get("description") or "",
                search_queries=list(r.get("search_queries") or []),
                keywords=list(r.get("keywords") or []),
                exclude_keywords=list(r.get("exclude_keywords") or []),
                journals=list(r.get("journals") or []),
                max_items=int(r.get("max_items") or 3),
                sort_order=int(r.get("sort_order") or 0),
                enabled=bool(r.get("enabled", True)),
            )
            for r in rows
        ]

    def load_sources(self, topics: list[TopicConfig]) -> list[SourceConfig]:
        id_to_slug = {t.id: t.slug for t in topics}
        rows = self._get("/digest_sources", {"select": "*", "enabled": "eq.true"})
        if not rows:
            # If DB has topics (meaning v2 schema is live) and user intentionally deleted all sources,
            # return empty only when DB is enabled and topics came from DB.
            if self.enabled and topics and not topics[0].id.startswith("default-"):
                return []
            return default_sources()
        result: list[SourceConfig] = []
        for r in rows:
            tid = str(r["topic_id"]) if r.get("topic_id") else None
            slug = id_to_slug.get(tid or "", "")
            if not slug:
                continue
            result.append(
                SourceConfig(
                    id=str(r["id"]),
                    topic_id=tid,
                    topic_slug=slug,
                    name=r["name"],
                    source_type=r.get("source_type") or "rss",
                    url=r["url"],
                    language=r.get("language") or "en",
                    enabled=True,
                )
            )
        return result

    def load_seen_hashes(self, days: int = 14) -> set[str]:
        cutoff = (datetime.now(timezone.utc) - timedelta(days=days)).strftime("%Y-%m-%dT%H:%M:%SZ")
        rows = self._get(
            "/digest_seen_urls",
            {"select": "url_hash", "seen_at": f"gte.{cutoff}", "limit": "5000"},
        )
        return {r["url_hash"] for r in rows if r.get("url_hash")}

    def load_recent_feedback(self, days: int = 30) -> dict[str, list[str]]:
        cutoff = (datetime.now(timezone.utc) - timedelta(days=days)).strftime("%Y-%m-%dT%H:%M:%SZ")
        rows = self._get(
            "/digest_items",
            {
                "select": "title,topic_name,feedback",
                "feedback": "not.is.null",
                "created_at": f"gte.{cutoff}",
                "order": "created_at.desc",
                "limit": "40",
            },
        )
        liked = [f"[{r['topic_name']}] {r['title']}" for r in rows if r.get("feedback") == "up"][:12]
        disliked = [f"[{r['topic_name']}] {r['title']}" for r in rows if r.get("feedback") == "down"][:12]
        return {"liked": liked, "disliked": disliked}

    def next_edition_number(self) -> int:
        rows = self._get(
            "/digest_editions",
            {"select": "edition_number", "order": "edition_number.desc", "limit": "1"},
        )
        if not rows:
            return 1
        return int(rows[0].get("edition_number") or 0) + 1

    def has_sent_today(self, date_str: str) -> bool:
        rows = self._get(
            "/digest_editions",
            {
                "select": "id",
                "edition_date": f"eq.{date_str}",
                "email_status": "eq.sent",
                "limit": "1",
            },
        )
        return bool(rows)

    def update_source_status(self, source_id: str, error: str | None = None) -> None:
        if not self.enabled or source_id.startswith("default-"):
            return
        self._patch(
            "/digest_sources",
            {"id": f"eq.{source_id}"},
            {
                "last_fetched_at": datetime.now(timezone.utc).isoformat(),
                "last_error": error[:300] if error else None,
            },
        )

    def save_edition(
        self,
        edition: DigestEdition,
        email_html: str,
        email_status: str,
        sent_to: str = "",
        email_error: str | None = None,
    ) -> str | None:
        if not self.enabled:
            return None
        ed_rows = self._post(
            "/digest_editions",
            {
                "edition_number": edition.edition_number,
                "edition_date": edition.edition_date,
                "title": edition.title,
                "overview": edition.overview,
                "reading_minutes": edition.reading_minutes,
                "item_count": edition.item_count,
                "sections": [s.to_dict() for s in edition.sections],
                "email_html": email_html,
                "email_status": email_status,
                "email_error": email_error,
                "sent_to": sent_to,
                "stats": edition.stats,
            },
        )
        if not ed_rows:
            return None
        edition_id = str(ed_rows[0]["id"])

        items_payload = []
        seen_payload = []
        for section in edition.sections:
            for item in section.items:
                items_payload.append(
                    {
                        "edition_id": edition_id,
                        "topic_slug": item.topic_slug,
                        "topic_name": item.topic_name,
                        "is_journal": item.is_journal,
                        "url_hash": item.url_hash,
                        "url": item.url,
                        "title": item.title,
                        "original_title": item.original_title,
                        "source_name": item.source_name,
                        "extra_sources": item.extra_sources,
                        "published_at": item.published_at,
                        "summary": item.summary,
                        "why_it_matters": item.why_it_matters,
                        "journal_meta": item.journal_meta,
                        "relevance_score": item.relevance_score,
                    }
                )
                seen_payload.append(
                    {
                        "url_hash": item.url_hash,
                        "url": item.url,
                        "title": item.original_title or item.title,
                    }
                )
        if items_payload:
            self._post("/digest_items", items_payload)
        if seen_payload:
            self._post(
                "/digest_seen_urls",
                seen_payload,
                extra_headers={"Prefer": "resolution=ignore-duplicates,return=minimal"},
            )
        return edition_id
