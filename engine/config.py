"""Environment loading and built-in default presets."""

from __future__ import annotations

import os
from datetime import timedelta, timezone
from pathlib import Path

from dotenv import load_dotenv

from .models import SettingsConfig, SourceConfig, TopicConfig

ROOT = Path(__file__).resolve().parent.parent
TZ_BJ = timezone(timedelta(hours=8))

# Load local .env if present (never overrides existing process env)
load_dotenv(ROOT / ".env", override=False)
load_dotenv(ROOT / "web" / ".env.local", override=False)


def env(key: str, default: str = "") -> str:
    return (os.environ.get(key) or default).strip()


def get_llm_config() -> tuple[str, str, str]:
    api_key = env("LLM_API_KEY") or env("DEEPSEEK_API_KEY")
    base_url = env("LLM_BASE_URL") or env("DEEPSEEK_BASE_URL") or "https://api.deepseek.com"
    model = env("LLM_MODEL") or env("DEEPSEEK_MODEL") or "deepseek-chat"
    return api_key, base_url, model


def get_smtp_config() -> dict[str, str | int]:
    return {
        "host": env("EMAIL_SMTP_HOST", "smtp.qq.com"),
        "port": int(env("EMAIL_SMTP_PORT", "465")),
        "sender": env("EMAIL_SENDER"),
        "password": env("EMAIL_PASSWORD"),
        "receiver": env("EMAIL_RECEIVER"),
    }


def default_settings() -> SettingsConfig:
    return SettingsConfig(
        site_title=env("SITE_TITLE", "Daily Briefing"),
        recipient_email=env("EMAIL_RECEIVER"),
        push_enabled=False,
        push_frequency="daily",
        push_time="08:00",
        max_items_per_edition=10,
        summary_style="balanced",
        lookback_hours=36,
        max_tavily_calls=int(env("MAX_TAVILY_CALLS", "10")),
        web_url=env("NEXT_PUBLIC_SITE_URL") or env("WEB_URL"),
    )


def default_topics() -> list[TopicConfig]:
    return [
        TopicConfig(
            id="default-ai-tech",
            slug="ai-tech",
            name="AI 与科技动态",
            kind="general",
            accent_color="#3B5BDB",
            description=(
                "关注前沿大模型发布、AI Agent 与编程工具演进、高价值开源项目、"
                "AI 落地产品与关键科技行业动态。过滤纯营销软文和标题党。"
            ),
            search_queries=[
                "AI LLM release OR AI agent breakthrough news",
                "大模型 AI Agent 开源 新产品 科技动态",
            ],
            keywords=["LLM", "Agent", "Claude", "Gemini", "OpenAI", "DeepSeek", "open source", "大模型", "开源"],
            exclude_keywords=["培训班", "免费领课", "股票涨停", "概念股"],
            max_items=3,
            sort_order=1,
        ),
        TopicConfig(
            id="default-nutrition",
            slug="nutrition-frontier",
            name="营养学热点与前沿",
            kind="general",
            accent_color="#2F6F4E",
            description=(
                "关注营养学与代谢健康领域的行业热点、权威指南更新、膳食干预新趋势、"
                "肠道菌群与功能性食品前沿进展。过滤伪科学养生谣言和保健品软广。"
            ),
            search_queries=[
                "nutrition science breakthrough metabolic health gut microbiome news",
                "营养学 前沿 膳食指南 肠道菌群 代谢健康",
            ],
            keywords=["nutrition", "dietary", "metabolic", "microbiome", "营养", "膳食", "代谢", "肠道菌群"],
            exclude_keywords=["微商", "减肥药代购", "神效", "偏方"],
            max_items=3,
            sort_order=2,
        ),
        TopicConfig(
            id="default-coffee",
            slug="coffee-world",
            name="咖啡领域",
            kind="general",
            accent_color="#9C5A2B",
            description=(
                "关注精品咖啡行业动态、生豆产区与处理法创新、烘焙与萃取技术、"
                "咖啡风味科学与重要赛事（WBC/WBrC）。过滤门店优惠券和探店广告。"
            ),
            search_queries=[
                "specialty coffee roasting brewing flavor science industry news",
                "精品咖啡 烘焙 萃取 处理法 风味 行业动态",
            ],
            keywords=["specialty coffee", "roasting", "extraction", "fermentation", "精品咖啡", "烘焙", "萃取", "风味"],
            exclude_keywords=["优惠券", "9.9元", "团购", "探店打卡"],
            max_items=2,
            sort_order=3,
        ),
        TopicConfig(
            id="default-journals",
            slug="top-journals",
            name="顶刊文献 · 营养与咖啡",
            kind="journal",
            accent_color="#8B2635",
            description=(
                "仅精选国际顶级期刊发表的营养学、代谢健康、膳食干预及咖啡风味化学/生物活性研究。"
                "重点关注 RCT、大型队列、机制突破与高水平综述。"
            ),
            keywords=[
                "nutrition", "diet", "dietary", "metabolic", "obesity", "microbiome",
                "gut microbiota", "polyphenol", "coffee", "caffeine", "chlorogenic",
                "roasting", "coffee flavor", "coffee aroma",
            ],
            exclude_keywords=["case report", "erratum", "corrigendum", "retraction"],
            journals=[
                "N Engl J Med", "Lancet", "JAMA", "BMJ", "Nat Med",
                "Nat Metab", "Cell Metab", "Am J Clin Nutr", "Obes Rev",
                "Gut", "Microbiome", "Food Chem", "J Agric Food Chem",
                "Trends Food Sci Technol", "Food Res Int", "npj Sci Food",
            ],
            max_items=3,
            sort_order=4,
        ),
    ]


def default_sources() -> list[SourceConfig]:
    presets = [
        ("ai-tech", "Hacker News · Best", "https://hnrss.org/best?count=15", "en"),
        ("ai-tech", "Simon Willison Weblog", "https://simonwillison.net/atom/everything/", "en"),
        ("ai-tech", "OpenAI News", "https://openai.com/news/rss.xml", "en"),
        ("ai-tech", "机器之心", "https://www.jiqizhixin.com/rss", "zh"),
        ("nutrition-frontier", "ScienceDaily · Nutrition", "https://www.sciencedaily.com/rss/health_medicine/nutrition.xml", "en"),
        ("nutrition-frontier", "Nature · Nutrition & Health", "https://www.nature.com/subjects/nutrition.rss", "en"),
        ("nutrition-frontier", "Harvard Nutrition Source", "https://nutritionsource.hsph.harvard.edu/feed/", "en"),
        ("coffee-world", "Daily Coffee News", "https://dailycoffeenews.com/feed/", "en"),
        ("coffee-world", "Sprudge", "https://sprudge.com/feed", "en"),
        ("coffee-world", "Perfect Daily Grind", "https://perfectdailygrind.com/feed/", "en"),
    ]
    return [
        SourceConfig(
            id=f"default-src-{idx}",
            topic_id=None,
            topic_slug=slug,
            name=name,
            source_type="rss",
            url=url,
            language=lang,
            enabled=True,
        )
        for idx, (slug, name, url, lang) in enumerate(presets, 1)
    ]
