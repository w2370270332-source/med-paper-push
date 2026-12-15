#!/usr/bin/env python3
"""Daily Briefing v2 — Main pipeline entry point.

Usage:
    python -m engine.run --dry-run          # Collect, synthesize & render local preview HTML (no email, no DB write)
    python -m engine.run --force            # Run immediately, save to Supabase, and send email
    python -m engine.run --force --no-email # Run and save draft to Supabase without emailing
    python -m engine.run                    # Scheduled mode: respects push_enabled, schedule window, and daily dedup
"""

from __future__ import annotations

import argparse
import json
import sys
from datetime import datetime
from pathlib import Path

from .collectors.journals import collect_top_journals
from .collectors.rss_feeds import collect_rss_sources
from .collectors.web_search import WebSearchCollector
from .config import ROOT, TZ_BJ
from .extractor import deduplicate_and_filter
from .mailer import render_newsletter_html, send_newsletter_email
from .models import RawItem, SettingsConfig
from .store import DigestStore
from .synthesizer import synthesize_edition

if sys.platform == "win32":
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")


def _should_run_now(settings: SettingsConfig, store: DigestStore, now_bj: datetime) -> tuple[bool, str]:
    if not settings.push_enabled:
        return False, "推送总开关 push_enabled=false"

    date_str = now_bj.strftime("%Y-%m-%d")
    if store.has_sent_today(date_str):
        return False, f"今日 ({date_str}) 已发送过简报"

    weekday_str = str(now_bj.weekday() + 1)  # 1=Mon .. 7=Sun
    if settings.push_frequency == "weekdays":
        allowed = settings.push_days or ["1", "2", "3", "4", "5"]
        if weekday_str not in allowed:
            return False, f"今天是周 {weekday_str}，不在指定工作日 {allowed} 内"
    elif settings.push_frequency == "weekly":
        target_days = settings.push_days or ["7"]
        if weekday_str not in target_days:
            return False, f"周报模式仅在周 {target_days} 发送，今天是周 {weekday_str}"

    # Check Beijing HH:MM push_time (allow 2-minute early tolerance for cron jitter)
    try:
        hh, mm = [int(x) for x in (settings.push_time or "08:00").split(":")[:2]]
        now_mins = now_bj.hour * 60 + now_bj.minute
        target_mins = hh * 60 + mm
        if now_mins + 2 < target_mins:
            return False, f"尚未到达设定推送时间 {settings.push_time}（当前 {now_bj:%H:%M}）"
    except Exception:
        pass

    return True, "满足定时推送条件"


def main() -> int:
    parser = argparse.ArgumentParser(description="Daily Briefing v2 Pipeline")
    parser.add_argument("--dry-run", action="store_true", help="生成本地预览 HTML，不发邮件、不写库")
    parser.add_argument("--force", action="store_true", help="忽略定时门控与总开关，立即执行")
    parser.add_argument("--no-email", action="store_true", help="生成并入库，但不发送邮件")
    parser.add_argument("--save-draft", action="store_true", help="dry-run 模式下仍将草稿写入 Supabase")
    args = parser.parse_args()

    now_bj = datetime.now(TZ_BJ)
    date_str = now_bj.strftime("%Y-%m-%d")
    print(f"=== Daily Briefing v2 启动 ({now_bj:%Y-%m-%d %H:%M} 北京时间) ===")

    store = DigestStore()
    try:
        settings = store.load_settings()
        topics = store.load_topics()
        sources = store.load_sources(topics)
        topics_by_slug = {t.slug: t for t in topics}

        print(f"配置加载完成：{len(topics)} 个启用主题，{len(sources)} 个 RSS 源，Supabase={'已连接' if store.enabled else '本地模式'}")

        if not args.dry_run and not args.force:
            ok, reason = _should_run_now(settings, store, now_bj)
            if not ok:
                print(f"[SKIP] {reason}")
                return 0

        # ── Step 1: Collect across all channels ───────────────────────────────
        raw_items: list[RawItem] = []

        # 1a. Web Search (Tavily with hard cap + automatic News RSS fallback)
        web_collector = WebSearchCollector(
            max_tavily_calls=settings.max_tavily_calls,
            lookback_hours=settings.lookback_hours,
        )
        for topic in topics:
            raw_items.extend(web_collector.collect_for_topic(topic))

        # 1b. RSS / Atom curated sources
        rss_items, source_statuses = collect_rss_sources(
            sources, topics_by_slug, lookback_hours=max(settings.lookback_hours, 48)
        )
        raw_items.extend(rss_items)
        if not args.dry_run:
            for sid, err in source_statuses.items():
                store.update_source_status(sid, err)

        # 1c. Top Academic Journals (PubMed)
        for topic in topics:
            if topic.kind == "journal":
                raw_items.extend(collect_top_journals(topic, lookback_hours=max(settings.lookback_hours, 72)))

        print(f"\n[COLLECT] 原始采集共 {len(raw_items)} 条（Tavily 本次消耗 {web_collector.tavily_calls_used}/{settings.max_tavily_calls} 次）")

        # ── Step 2: Deduplicate & filter ──────────────────────────────────────
        seen_hashes = set() if args.dry_run else store.load_seen_hashes(days=14)
        clean_items = deduplicate_and_filter(raw_items, seen_hashes, topics_by_slug)
        print(f"[DEDUP] 去重与过滤后剩余 {len(clean_items)} 条候选")

        if not clean_items:
            print("[INFO] 本次无新内容可整合，结束。")
            return 0

        # ── Step 3: AI Triage, Clustering & Editorial Synthesis ───────────────
        feedback = store.load_recent_feedback(days=30)
        edition_num = store.next_edition_number() if store.enabled else 1
        stats = {
            "tavily_calls": web_collector.tavily_calls_used,
            "raw_collected": len(raw_items),
            "after_dedup": len(clean_items),
        }

        edition = synthesize_edition(
            candidates=clean_items,
            topics=topics,
            settings=settings,
            feedback=feedback,
            edition_number=edition_num,
            date_str=date_str,
            stats=stats,
        )

        if edition.item_count == 0:
            print("[INFO] 经 AI 精选后无达到阈值的条目，结束。")
            return 0

        # ── Step 4: Render Newsletter HTML ────────────────────────────────────
        html_body = render_newsletter_html(edition, settings)

        out_dir = ROOT / "engine" / ".output"
        out_dir.mkdir(parents=True, exist_ok=True)
        preview_path = out_dir / "preview_email.html"
        json_path = out_dir / "edition.json"
        preview_path.write_text(html_body, encoding="utf-8")
        json_path.write_text(json.dumps(edition.to_dict(), ensure_ascii=False, indent=2), encoding="utf-8")
        print(f"\n[RENDER] 已生成精美邮件 HTML ({edition.item_count} 条) → {preview_path}")

        if args.dry_run:
            if args.save_draft and store.enabled:
                ed_id = store.save_edition(edition, html_body, email_status="draft")
                print(f"[STORE] Dry-run 草稿已写入 Supabase (id={ed_id})")
            print("[DRY-RUN] 完成！未发送邮件。")
            return 0

        # ── Step 5: Send Email & Persist Edition ──────────────────────────────
        email_status = "skipped"
        email_error = None
        sent_to = settings.recipient_email

        if not args.no_email:
            ok, err = send_newsletter_email(sent_to, edition, html_body, settings)
            if ok:
                email_status = "sent"
                print(f"[MAIL] 简报邮件已成功发送至 {sent_to}")
            else:
                email_status = "failed"
                email_error = err
                print(f"[MAIL ERROR] 发送失败: {err}")

        ed_id = store.save_edition(
            edition=edition,
            email_html=html_body,
            email_status=email_status,
            sent_to=sent_to,
            email_error=email_error,
        )
        if ed_id:
            print(f"[STORE] 第 #{edition.edition_number} 期简报已存档至 Supabase (id={ed_id})")

        return 0 if email_status != "failed" else 1
    finally:
        store.close()


if __name__ == "__main__":
    raise SystemExit(main())
