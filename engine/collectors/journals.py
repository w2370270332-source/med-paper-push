"""Lightweight PubMed top-journal collector (Nutrition & Coffee focus)."""

from __future__ import annotations

import xml.etree.ElementTree as ET
from datetime import datetime, timedelta, timezone

import httpx

from ..models import RawItem, TopicConfig

EUTILS_BASE = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils"

# General medical journals require strict domain keyword filtering so irrelevant clinical papers are excluded
GENERAL_MEDICAL_JOURNALS = {
    "N Engl J Med",
    "Lancet",
    "JAMA",
    "BMJ",
    "Nat Med",
    "Nature Medicine",
    "Science",
    "Nature",
}

DEFAULT_DOMAIN_TERMS = [
    "nutrition",
    "diet",
    "dietary",
    "metabolic",
    "obesity",
    "microbiome",
    "gut microbiota",
    "coffee",
    "caffeine",
    "chlorogenic acid",
    "polyphenol",
]

COFFEE_FOOD_TERMS = [
    "coffee",
    "caffeine",
    "coffea",
    "arabica",
    "robusta",
    "chlorogenic",
    "roasting",
    "espresso",
    "brew",
    "aroma",
    "flavor",
    "polyphenol",
    "flavonoid",
    "dietary",
    "nutrition",
    "gut microbiota",
]


def _build_pubmed_queries(topic: TopicConfig, days_back: int) -> list[str]:
    journals = [j.strip() for j in topic.journals if j.strip()]
    if not journals:
        return []

    end_dt = datetime.now(timezone.utc)
    start_dt = end_dt - timedelta(days=max(days_back, 3))
    date_filter = f'("{start_dt:%Y/%m/%d}"[PDAT] : "{end_dt:%Y/%m/%d}"[PDAT])'

    general = [j for j in journals if j in GENERAL_MEDICAL_JOURNALS]
    specialist = [j for j in journals if j not in GENERAL_MEDICAL_JOURNALS]

    domain_terms = topic.keywords or DEFAULT_DOMAIN_TERMS
    term_clause = "(" + " OR ".join(f'"{t}"[Title/Abstract]' for t in domain_terms[:18]) + ")"
    food_clause = "(" + " OR ".join(f'"{t}"[Title/Abstract]' for t in COFFEE_FOOD_TERMS) + ")"

    queries: list[str] = []
    if general:
        j_clause = "(" + " OR ".join(f'"{j}"[Journal]' for j in general) + ")"
        queries.append(f"{j_clause} AND {term_clause} AND {date_filter}")
    if specialist:
        j_clause = "(" + " OR ".join(f'"{j}"[Journal]' for j in specialist) + ")"
        queries.append(f"{j_clause} AND {food_clause} AND {date_filter}")
    return queries


def _text_of(elem: ET.Element | None) -> str:
    if elem is None:
        return ""
    return "".join(elem.itertext()).strip()


def _parse_pubmed_xml(xml_text: str, topic: TopicConfig) -> list[RawItem]:
    items: list[RawItem] = []
    try:
        root = ET.fromstring(xml_text)
    except ET.ParseError as e:
        print(f"  [PUBMED WARN] XML 解析失败: {e}")
        return []

    for article in root.findall(".//PubmedArticle"):
        pmid = _text_of(article.find(".//MedlineCitation/PMID"))
        title = _text_of(article.find(".//Article/ArticleTitle"))
        if not title:
            continue

        journal = (
            _text_of(article.find(".//Article/Journal/ISOAbbreviation"))
            or _text_of(article.find(".//Article/Journal/Title"))
            or "PubMed"
        )

        # Abstract
        abs_parts = []
        for ab in article.findall(".//Article/Abstract/AbstractText"):
            label = ab.attrib.get("Label")
            txt = _text_of(ab)
            if txt:
                abs_parts.append(f"{label}: {txt}" if label else txt)
        abstract = " ".join(abs_parts).strip()

        # Skip papers without abstract (usually letters/editorials/errata)
        if len(abstract) < 80:
            continue

        # Exclude keywords
        lower_combo = (title + " " + abstract).lower()
        if any(ex.lower() in lower_combo for ex in topic.exclude_keywords if ex.strip()):
            continue

        # DOI
        doi = ""
        for aid in article.findall(".//PubmedData/ArticleIdList/ArticleId"):
            if aid.attrib.get("IdType") == "doi":
                doi = _text_of(aid)
                break

        # Publication types
        pub_types = [
            _text_of(pt)
            for pt in article.findall(".//Article/PublicationTypeList/PublicationType")
            if _text_of(pt) and _text_of(pt) != "Journal Article"
        ]

        # Authors (first 3)
        authors = []
        for au in article.findall(".//Article/AuthorList/Author")[:3]:
            last = _text_of(au.find("LastName"))
            init = _text_of(au.find("Initials"))
            if last:
                authors.append(f"{last} {init}".strip())

        # Date
        pub_year = _text_of(article.find(".//Article/Journal/JournalIssue/PubDate/Year"))
        pub_month = _text_of(article.find(".//Article/Journal/JournalIssue/PubDate/Month"))
        pub_day = _text_of(article.find(".//Article/Journal/JournalIssue/PubDate/Day")) or "01"
        published_at = None
        if pub_year.isdigit():
            try:
                month_num = (
                    int(pub_month)
                    if pub_month.isdigit()
                    else datetime.strptime(pub_month[:3], "%b").month
                )
                published_at = f"{int(pub_year):04d}-{month_num:02d}-{int(pub_day) if pub_day.isdigit() else 1:02d}T00:00:00Z"
            except Exception:
                published_at = f"{pub_year}-01-01T00:00:00Z"

        url = f"https://doi.org/{doi}" if doi else f"https://pubmed.ncbi.nlm.nih.gov/{pmid}/"
        items.append(
            RawItem(
                topic_slug=topic.slug,
                topic_name=topic.name,
                title=title.rstrip("."),
                url=url,
                source_name=journal,
                snippet=abstract[:2400],
                full_text=abstract,
                published_at=published_at,
                is_journal=True,
                journal_meta={
                    "journal": journal,
                    "doi": doi,
                    "pmid": pmid,
                    "authors": ", ".join(authors) + (" et al." if len(authors) == 3 else ""),
                    "pub_types": pub_types[:2],
                },
            )
        )
    return items


def collect_top_journals(topic: TopicConfig, lookback_hours: int = 72) -> list[RawItem]:
    if topic.kind != "journal":
        return []
    days_back = max(3, min(14, (lookback_hours + 23) // 24 + 2))
    queries = _build_pubmed_queries(topic, days_back=days_back)
    if not queries:
        return []

    pmids: list[str] = []
    with httpx.Client(timeout=20.0) as client:
        for q in queries:
            try:
                resp = client.get(
                    f"{EUTILS_BASE}/esearch.fcgi",
                    params={
                        "db": "pubmed",
                        "term": q,
                        "retmax": "25",
                        "sort": "pub+date",
                        "retmode": "json",
                    },
                )
                if resp.status_code >= 400:
                    continue
                idlist = resp.json().get("esearchresult", {}).get("idlist") or []
                for pid in idlist:
                    if pid not in pmids:
                        pmids.append(pid)
            except Exception as e:
                print(f"  [PUBMED WARN] esearch 失败: {e}")

        if not pmids:
            print(f"  [PUBMED] {topic.name}: 近 {days_back} 天无新顶刊文献")
            return []

        try:
            fetch_resp = client.get(
                f"{EUTILS_BASE}/efetch.fcgi",
                params={"db": "pubmed", "id": ",".join(pmids[:35]), "retmode": "xml"},
            )
            if fetch_resp.status_code >= 400:
                return []
            items = _parse_pubmed_xml(fetch_resp.text, topic)
            print(f"  [PUBMED] {topic.name}: 检出 {len(pmids)} 篇，保留有摘要顶刊 {len(items)} 篇")
            return items
        except Exception as e:
            print(f"  [PUBMED WARN] efetch 失败: {e}")
            return []
