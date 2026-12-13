"""Two-stage LLM triage, cross-source clustering, and editorial synthesis."""

from __future__ import annotations

import json
import math
import re
from typing import Any

from openai import OpenAI

from .config import get_llm_config
from .extractor import enrich_full_text
from .models import (
    CuratedItem,
    DigestEdition,
    EditionSection,
    RawItem,
    SettingsConfig,
    TopicConfig,
)

STYLE_INSTRUCTIONS = {
    "concise": "每条摘要控制在 2 句以内（约 60–90 字），极致精炼，直击结论。",
    "balanced": "每条摘要控制在 2–3 句（约 90–140 字），兼顾关键事实/数据与上下文。",
    "deep": "每条摘要控制在 3–4 句（约 140–210 字），深入拆解背景、关键数据与影响。",
}


def _extract_json(raw: str) -> dict[str, Any]:
    text = (raw or "").strip()
    if text.startswith("```"):
        text = re.sub(r"^```(?:json)?\s*", "", text)
        text = re.sub(r"\s*```$", "", text)
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        m = re.search(r"\{[\s\S]*\}", text)
        if m:
            return json.loads(m.group(0))
        raise


def _llm_json(client: OpenAI, model: str, system: str, user: str, temperature: float = 0.25) -> dict[str, Any]:
    kwargs: dict[str, Any] = {
        "model": model,
        "messages": [
            {"role": "system", "content": system},
            {"role": "user", "content": user},
        ],
        "temperature": temperature,
        "response_format": {"type": "json_object"},
    }
    resp = client.chat.completions.create(**kwargs)
    content = resp.choices[0].message.content or "{}"
    return _extract_json(content)


def _fallback_edition(
    candidates_by_topic: dict[str, list[RawItem]],
    topics: list[TopicConfig],
    settings: SettingsConfig,
    edition_number: int,
    date_str: str,
    stats: dict[str, Any],
) -> DigestEdition:
    """Clean deterministic fallback when no LLM API key is configured (e.g., offline preview)."""
    sections: list[EditionSection] = []
    overview: list[str] = []
    remaining = settings.max_items_per_edition

    for topic in topics:
        raw_list = candidates_by_topic.get(topic.slug, [])
        if not raw_list or remaining <= 0:
            continue
        take = min(topic.max_items, remaining, len(raw_list))
        curated: list[CuratedItem] = []
        for item in raw_list[:take]:
            snippet = (item.snippet or "").strip()
            if len(snippet) > 180:
                snippet = snippet[:177] + "..."
            curated.append(
                CuratedItem(
                    topic_slug=topic.slug,
                    topic_name=topic.name,
                    accent_color=topic.accent_color,
                    is_journal=item.is_journal,
                    url=item.url,
                    url_hash=item.url_hash,
                    title=item.title,
                    original_title=item.title,
                    source_name=item.source_name,
                    published_at=item.published_at,
                    summary=snippet or "点击原文查看详情。",
                    why_it_matters="（本地预览模式：配置 DEEPSEEK_API_KEY 后将自动生成深度整合与亮点解读）",
                    journal_meta=item.journal_meta if item.is_journal else None,
                    relevance_score=7,
                )
            )
        if curated:
            overview.append(f"**{topic.name}**：{curated[0].title}")
            sections.append(
                EditionSection(
                    topic_slug=topic.slug,
                    topic_name=topic.name,
                    accent_color=topic.accent_color,
                    is_journal=(topic.kind == "journal"),
                    items=curated,
                )
            )
            remaining -= len(curated)

    total = sum(len(s.items) for s in sections)
    return DigestEdition(
        edition_number=edition_number,
        edition_date=date_str,
        title=f"{settings.site_title} · {date_str}",
        overview=overview or ["本期已完成全网信源抓取。"],
        reading_minutes=max(2, math.ceil(total * 0.45)),
        sections=sections,
        stats={**stats, "model": "fallback-no-llm"},
    )


def synthesize_edition(
    candidates: list[RawItem],
    topics: list[TopicConfig],
    settings: SettingsConfig,
    feedback: dict[str, list[str]],
    edition_number: int,
    date_str: str,
    stats: dict[str, Any],
) -> DigestEdition:
    """Run Stage 1 triage/clustering + Stage 2 full-text editorial synthesis."""
    by_topic: dict[str, list[RawItem]] = {t.slug: [] for t in topics}
    for item in candidates:
        if item.topic_slug in by_topic:
            by_topic[item.topic_slug].append(item)

    api_key, base_url, model = get_llm_config()
    if not api_key:
        print("  [LLM] 未检测到 DEEPSEEK_API_KEY / LLM_API_KEY，使用本地预览回退模式")
        return _fallback_edition(by_topic, topics, settings, edition_number, date_str, stats)

    client = OpenAI(api_key=api_key, base_url=base_url, timeout=90.0)
    style_rule = STYLE_INSTRUCTIONS.get(settings.summary_style, STYLE_INSTRUCTIONS["balanced"])

    feedback_block = ""
    if feedback.get("liked") or feedback.get("disliked"):
        liked_str = "\n".join(f"  - {x}" for x in feedback.get("liked", [])) or "  （暂无）"
        disliked_str = "\n".join(f"  - {x}" for x in feedback.get("disliked", [])) or "  （暂无）"
        feedback_block = (
            f"\n读者近期历史反馈（请据此校准选材偏好）：\n"
            f"- 喜欢的方向：\n{liked_str}\n"
            f"- 不感兴趣的方向（请降权或过滤）：\n{disliked_str}\n"
        )

    # ── Stage 1: Per-topic triage, scoring & cross-source clustering ──────────
    selected_clusters: list[tuple[TopicConfig, list[dict[str, Any]]]] = []
    winners_to_extract: list[RawItem] = []

    for topic in topics:
        pool = by_topic.get(topic.slug, [])[:24]
        if not pool:
            continue

        compact_list = [
            {
                "idx": idx,
                "source": it.source_name,
                "title": it.title,
                "snippet": (it.snippet or "")[:360],
                "journal": it.journal_meta.get("journal", "") if it.is_journal else "",
            }
            for idx, it in enumerate(pool)
        ]

        triage_sys = (
            "你是一位资深个人情报主编。请从候选条目中严格筛选最具信息增量、最贴合读者兴趣的内容，"
            "并将报道同一事件/同一研究的多条候选合并为一条。\n"
            "只输出严格合法的 JSON，不要输出任何额外解释。"
        )
        triage_user = f"""主题：{topic.name}（类型：{'顶刊学术文献' if topic.kind == 'journal' else '全网资讯'}）
读者兴趣说明：{topic.description}
期望最多选出：{topic.max_items} 条（宁缺毋滥，若质量一般可选少于上限）
{feedback_block}
候选列表：
{json.dumps(compact_list, ensure_ascii=False)}

请输出 JSON：
{{
  "selected": [
    {{
      "primary_idx": 0,
      "merged_indices": [3],
      "score": 9,
      "reason": "一句话入选理由"
    }}
  ]
}}
规则：
1. score 为 1–10 整数，低于 6 分不要入选；
2. 若多条候选讲的是同一件事，请把主条目放 primary_idx，其余放 merged_indices（避免重复推送）；
3. 按重要程度降序排列，最多返回 {topic.max_items} 条。"""

        try:
            res = _llm_json(client, model, triage_sys, triage_user, temperature=0.15)
            picks = res.get("selected") or []
        except Exception as e:
            print(f"  [LLM WARN] Stage 1 ({topic.name}) 失败: {e}，回退取前 {topic.max_items} 条")
            picks = [{"primary_idx": i, "merged_indices": [], "score": 7} for i in range(min(topic.max_items, len(pool)))]

        valid_picks: list[dict[str, Any]] = []
        used_idx: set[int] = set()
        for p in picks[: topic.max_items]:
            pidx = p.get("primary_idx")
            if not isinstance(pidx, int) or pidx < 0 or pidx >= len(pool) or pidx in used_idx:
                continue
            used_idx.add(pidx)
            merged = [
                m
                for m in (p.get("merged_indices") or [])
                if isinstance(m, int) and 0 <= m < len(pool) and m != pidx and m not in used_idx
            ]
            used_idx.update(merged)
            primary_item = pool[pidx]
            merged_items = [pool[m] for m in merged]
            winners_to_extract.append(primary_item)
            valid_picks.append(
                {
                    "primary": primary_item,
                    "merged": merged_items,
                    "score": max(1, min(10, int(p.get("score") or 7))),
                }
            )

        if valid_picks:
            selected_clusters.append((topic, valid_picks))
            print(f"  [TRIAGE] {topic.name}: {len(pool)} 条候选 → 精选 {len(valid_picks)} 条")

    # Enforce global max_items_per_edition proportionally (keep highest scores)
    total_selected = sum(len(picks) for _, picks in selected_clusters)
    if total_selected > settings.max_items_per_edition:
        all_refs = [
            (t_idx, p_idx, p["score"])
            for t_idx, (_, picks) in enumerate(selected_clusters)
            for p_idx, p in enumerate(picks)
        ]
        all_refs.sort(key=lambda x: x[2], reverse=True)
        keep_set = {(t_idx, p_idx) for t_idx, p_idx, _ in all_refs[: settings.max_items_per_edition]}
        trimmed: list[tuple[TopicConfig, list[dict[str, Any]]]] = []
        for t_idx, (topic, picks) in enumerate(selected_clusters):
            kept_p = [p for p_idx, p in enumerate(picks) if (t_idx, p_idx) in keep_set]
            if kept_p:
                trimmed.append((topic, kept_p))
        selected_clusters = trimmed

    # ── Enrich full text ONLY for the selected winners ────────────────────────
    print(f"  [EXTRACT] 正在提取 {len(winners_to_extract)} 条入选内容的正文...")
    enrich_full_text(winners_to_extract)

    # ── Stage 2: High-craft editorial synthesis ───────────────────────────────
    sections: list[EditionSection] = []
    for topic, picks in selected_clusters:
        is_journal = topic.kind == "journal"
        bundle = []
        for idx, p in enumerate(picks):
            prim: RawItem = p["primary"]
            merged_list: list[RawItem] = p["merged"]
            entry: dict[str, Any] = {
                "idx": idx,
                "source": prim.source_name,
                "title": prim.title,
                "content": (prim.full_text or prim.snippet or "")[:2800],
            }
            if merged_list:
                entry["other_reports"] = [
                    {"source": m.source_name, "title": m.title, "snippet": (m.snippet or "")[:400]}
                    for m in merged_list
                ]
            if is_journal:
                entry["journal_meta"] = prim.journal_meta
            bundle.append(entry)

        if is_journal:
            syn_sys = (
                "你是一位顶尖学术简报编辑（专精营养学、代谢健康与咖啡风味化学）。"
                "请将给定顶刊英文/中文论文全部翻译并提炼为清晰、严谨、易读的简体中文学术卡片。"
                "强制要求：title、study_type、summary、key_data、why_it_matters 必须全部使用简体中文，"
                "严禁残留未翻译的英文句子（专有名词/缩写如 RCT、BMI、GLP-1、GC-MS 等可保留）。"
                "数据必须忠实于原文，禁止夸大结论。只输出严格合法的 JSON。"
            )
            syn_user = f"""风格要求：{style_rule}
重要结论/核心数据可用 **加粗** 标注（最多 2 处）。
所有输出字段必须为简体中文（英文原文务必完整翻译为自然流畅的中文）。

论文列表：
{json.dumps(bundle, ensure_ascii=False)}

请输出 JSON：
{{
  "items": [
    {{
      "idx": 0,
      "title": "精准流畅的简体中文标题（英文标题必须完整意译）",
      "study_type": "中文研究类型，如 随机对照试验(RCT) / 前瞻性队列 / 机制研究 / 系统综述 / 风味化学分析",
      "summary": "2–3 句简体中文整合研究目的与核心发现，关键结果用 **加粗**",
      "key_data": "一行简体中文提炼关键样本量/效应量/主要化合物或指标（若摘要未报具体数值则写简明核心指标）",
      "why_it_matters": "一句简体中文点明临床/科学意义或关键局限"
    }}
  ]
}}"""
        else:
            syn_sys = (
                "你是一位品位克制、信息密度极高的中文科技与生活方式简报主编（参考 Morning Brew 与 The Economist Espresso 风格）。"
                "你的任务是将中英文素材全部翻译并整合为清晰、有洞见、去水分的简体中文摘要；如果同一条目包含多个媒体来源，请融合各方信息写出统一解读。"
                "强制要求：所有输出字段（title、summary、why_it_matters）必须全部使用自然流畅的简体中文，"
                "凡是英文报道/博客必须完整翻译为中文，严禁直接照搬英文原文（仅保留通用专有名词如 OpenAI、Claude、LLM、WBC 等）。"
                "只输出严格合法的 JSON。"
            )
            syn_user = f"""主题：{topic.name}
风格要求：{style_rule}
关键事实或数字可用 **加粗** 标注（每条最多 2 处，不要滥用）。
凡是英文素材，标题与正文摘要必须全部翻译成地道简体中文。

待整合素材：
{json.dumps(bundle, ensure_ascii=False)}

请输出 JSON：
{{
  "items": [
    {{
      "idx": 0,
      "title": "凝练准确的简体中文标题（英文原标题必须翻译，不标题党）",
      "summary": "简体中文整合后的核心内容摘要，若有多个来源请融合撰写",
      "why_it_matters": "一句简体中文：为什么这条信息值得读者关注 / 潜在趋势"
    }}
  ]
}}"""

        try:
            syn_res = _llm_json(client, model, syn_sys, syn_user, temperature=0.3)
            syn_by_idx = {int(it["idx"]): it for it in (syn_res.get("items") or []) if "idx" in it}
        except Exception as e:
            print(f"  [LLM WARN] Stage 2 ({topic.name}) 失败: {e}")
            syn_by_idx = {}

        curated_items: list[CuratedItem] = []
        for idx, p in enumerate(picks):
            prim = p["primary"]
            merged_list = p["merged"]
            s_out = syn_by_idx.get(idx, {})

            j_meta = None
            if is_journal:
                j_meta = {
                    "journal": prim.journal_meta.get("journal") or prim.source_name,
                    "study_type": s_out.get("study_type")
                    or (", ".join(prim.journal_meta.get("pub_types") or []) or "Original Research"),
                    "key_data": s_out.get("key_data") or "",
                    "doi": prim.journal_meta.get("doi") or "",
                    "pmid": prim.journal_meta.get("pmid") or "",
                    "authors": prim.journal_meta.get("authors") or "",
                }

            curated_items.append(
                CuratedItem(
                    topic_slug=topic.slug,
                    topic_name=topic.name,
                    accent_color=topic.accent_color,
                    is_journal=is_journal,
                    url=prim.url,
                    url_hash=prim.url_hash,
                    title=(s_out.get("title") or prim.title).strip(),
                    original_title=prim.title,
                    source_name=prim.source_name,
                    extra_sources=[{"name": m.source_name, "url": m.url} for m in merged_list],
                    published_at=prim.published_at,
                    summary=(s_out.get("summary") or prim.snippet[:220]).strip(),
                    why_it_matters=(s_out.get("why_it_matters") or "").strip(),
                    journal_meta=j_meta,
                    relevance_score=p["score"],
                )
            )

        if curated_items:
            sections.append(
                EditionSection(
                    topic_slug=topic.slug,
                    topic_name=topic.name,
                    accent_color=topic.accent_color,
                    is_journal=is_journal,
                    items=curated_items,
                )
            )

    # ── Global TL;DR overview (3–4 punchy bullets) ────────────────────────────
    overview: list[str] = []
    if sections:
        headline_dump = [
            {"topic": s.topic_name, "title": it.title, "summary": it.summary}
            for s in sections
            for it in s.items
        ]
        try:
            ov_res = _llm_json(
                client,
                model,
                "你是简报主编。请根据本期所有精选条目，提炼 3 到 4 条「今日速览」要点（每条不超过 40 字，开头用 **主题词** 加粗），只输出 JSON。",
                f"本期条目：\n{json.dumps(headline_dump, ensure_ascii=False)}\n\n输出格式：{{\"overview\": [\"**关键词**：一句话要点\", ...]}}",
                temperature=0.3,
            )
            overview = [str(x).strip() for x in (ov_res.get("overview") or []) if str(x).strip()][:4]
        except Exception:
            overview = [f"**{s.topic_name}**：{s.items[0].title}" for s in sections[:4]]

    total_items = sum(len(s.items) for s in sections)
    reading_minutes = max(2, math.ceil(total_items * 0.45))

    return DigestEdition(
        edition_number=edition_number,
        edition_date=date_str,
        title=f"{settings.site_title} · {date_str}",
        overview=overview or ["本期精选内容已整理完毕。"],
        reading_minutes=reading_minutes,
        sections=sections,
        stats={**stats, "selected": total_items, "model": model},
    )
