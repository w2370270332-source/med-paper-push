"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  Bookmark,
  ExternalLink,
  Eye,
  Sparkles,
  ThumbsDown,
  ThumbsUp,
  X,
  ArrowUpRight,
  Clock,
  FileText,
} from "lucide-react";
import { createClient } from "@/lib/supabase";
import type { DigestEdition, DigestItem, DigestTopic } from "@/lib/types";

function RichText({ text }: { text: string }) {
  const parts = (text || "").split(/(\*\*.*?\*\*)/g);
  return (
    <>
      {parts.map((part, idx) =>
        part.startsWith("**") && part.endsWith("**") ? (
          <strong key={idx} className="font-semibold text-[#1C1917]">
            {part.slice(2, -2)}
          </strong>
        ) : (
          <span key={idx}>{part}</span>
        ),
      )}
    </>
  );
}

function formatCnDate(dateStr: string) {
  const [y, m, d] = dateStr.split("-");
  if (!y || !m || !d) return dateStr;
  return `${y} 年 ${Number(m)} 月 ${Number(d)} 日`;
}

interface Props {
  editions: DigestEdition[];
  initialItems: DigestItem[];
  bookmarkedItems: DigestItem[];
  topics: DigestTopic[];
  schemaMissing?: boolean;
}

export function DigestReader({
  editions,
  initialItems,
  bookmarkedItems: initialBookmarks,
  topics,
  schemaMissing,
}: Props) {
  const [selectedEditionId, setSelectedEditionId] = useState<string>(
    editions[0]?.id || "",
  );
  const [itemsByEdition, setItemsByEdition] = useState<Record<string, DigestItem[]>>(
    editions[0] ? { [editions[0].id]: initialItems } : {},
  );
  const [bookmarks, setBookmarks] = useState<DigestItem[]>(initialBookmarks);
  const [activeTopic, setActiveTopic] = useState<string>("all"); // "all" | "bookmarks" | topic_slug
  const [loadingEdition, setLoadingEdition] = useState(false);
  const [previewHtml, setPreviewHtml] = useState<string | null>(null);

  const supabase = useMemo(() => createClient(), []);
  const accentMap = useMemo(() => {
    const map: Record<string, string> = {};
    for (const t of topics) map[t.slug] = t.accent_color;
    return map;
  }, [topics]);

  const currentEdition = editions.find((e) => e.id === selectedEditionId) || editions[0];
  const currentItems =
    activeTopic === "bookmarks"
      ? bookmarks
      : itemsByEdition[selectedEditionId] || [];

  const visibleItems = useMemo(() => {
    if (activeTopic === "all" || activeTopic === "bookmarks") return currentItems;
    return currentItems.filter((it) => it.topic_slug === activeTopic);
  }, [currentItems, activeTopic]);

  // Group visible items by topic while preserving topic order
  const groupedSections = useMemo(() => {
    const groups: { slug: string; name: string; color: string; isJournal: boolean; items: DigestItem[] }[] = [];
    const seen = new Map<string, number>();
    for (const item of visibleItems) {
      const idx = seen.get(item.topic_slug);
      if (idx === undefined) {
        seen.set(item.topic_slug, groups.length);
        groups.push({
          slug: item.topic_slug,
          name: item.topic_name,
          color: accentMap[item.topic_slug] || (item.is_journal ? "#8B2635" : "#3B5BDB"),
          isJournal: item.is_journal,
          items: [item],
        });
      } else {
        groups[idx].items.push(item);
      }
    }
    return groups;
  }, [visibleItems, accentMap]);

  const handleSelectEdition = async (editionId: string) => {
    setSelectedEditionId(editionId);
    if (activeTopic === "bookmarks") setActiveTopic("all");
    if (itemsByEdition[editionId]) return;
    setLoadingEdition(true);
    const { data } = await supabase
      .from("digest_items")
      .select("*")
      .eq("edition_id", editionId)
      .order("relevance_score", { ascending: false });
    setItemsByEdition((prev) => ({
      ...prev,
      [editionId]: (data as DigestItem[]) || [],
    }));
    setLoadingEdition(false);
  };

  const toggleBookmark = async (item: DigestItem) => {
    const nextVal = !item.bookmarked;
    const patchItem = (list: DigestItem[]) =>
      list.map((it) => (it.id === item.id ? { ...it, bookmarked: nextVal } : it));

    setItemsByEdition((prev) => ({
      ...prev,
      [item.edition_id]: patchItem(prev[item.edition_id] || []),
    }));
    setBookmarks((prev) =>
      nextVal
        ? [{ ...item, bookmarked: true }, ...prev.filter((b) => b.id !== item.id)]
        : prev.filter((b) => b.id !== item.id),
    );

    await supabase
      .from("digest_items")
      .update({ bookmarked: nextVal })
      .eq("id", item.id);
  };

  const setFeedback = async (item: DigestItem, val: "up" | "down") => {
    const nextVal = item.feedback === val ? null : val;
    const patchItem = (list: DigestItem[]) =>
      list.map((it) => (it.id === item.id ? { ...it, feedback: nextVal } : it));

    setItemsByEdition((prev) => ({
      ...prev,
      [item.edition_id]: patchItem(prev[item.edition_id] || []),
    }));
    setBookmarks((prev) => patchItem(prev));

    await supabase
      .from("digest_items")
      .update({ feedback: nextVal })
      .eq("id", item.id);
  };

  if (schemaMissing) {
    return (
      <div className="mx-auto max-w-2xl rounded-2xl border border-[#E7E4DC] bg-white p-8 text-center">
        <div className="mx-auto mb-4 flex h-11 w-11 items-center justify-center rounded-full bg-[#FAF8F4] border border-[#E7E4DC]">
          <Sparkles className="w-5 h-5 text-[#1C1917]" />
        </div>
        <h2 className="font-editorial text-xl font-semibold text-[#1C1917]">
          尚未初始化 v2 数据库表
        </h2>
        <p className="mt-2 text-sm text-[#57534E] leading-relaxed">
          请在 Supabase 控制台的 SQL Editor 中执行仓库里的{" "}
          <code className="rounded bg-[#F4F1EA] px-1.5 py-0.5 text-xs text-[#1C1917]">
            supabase/schema_v2.sql
          </code>{" "}
          脚本，即可自动创建新表与四大默认主题。
        </p>
      </div>
    );
  }

  if (!currentEdition) {
    return (
      <div className="mx-auto max-w-2xl rounded-2xl border border-[#E7E4DC] bg-white p-10 text-center">
        <div className="mx-auto mb-4 flex h-11 w-11 items-center justify-center rounded-full bg-[#FAF8F4] border border-[#E7E4DC]">
          <FileText className="w-5 h-5 text-[#1C1917]" />
        </div>
        <h2 className="font-editorial text-2xl font-semibold text-[#1C1917]">
          等待第一期简报送达
        </h2>
        <p className="mt-2.5 text-sm text-[#57534E] max-w-md mx-auto leading-relaxed">
          你的四大兴趣主题（AI 与科技、营养学前沿、咖啡领域、顶刊文献）已就绪。先检查兴趣与信源，或前往推送设置手动生成第一期。
        </p>
        <div className="mt-6 flex items-center justify-center gap-3">
          <Link
            href="/topics"
            className="rounded-full border border-[#D6D2C8] bg-white px-5 py-2 text-sm font-medium text-[#1C1917] hover:bg-[#F4F1EA] transition"
          >
            查看兴趣与信源
          </Link>
          <Link
            href="/delivery"
            className="rounded-full bg-[#1C1917] px-5 py-2 text-sm font-medium text-[#FAF9F6] hover:bg-[#2E2A27] transition"
          >
            前往推送设置 →
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl">
      {/* Top Bar: Edition Selector + Topic Filter Pills */}
      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2">
          <select
            value={selectedEditionId}
            onChange={(e) => handleSelectEdition(e.target.value)}
            className="rounded-full border border-[#E2DED5] bg-white px-4 py-1.5 text-sm font-medium text-[#1C1917] focus:border-[#1C1917] focus:outline-none cursor-pointer"
          >
            {editions.map((ed) => (
              <option key={ed.id} value={ed.id}>
                Issue #{String(ed.edition_number).padStart(2, "0")} · {ed.edition_date}（{ed.item_count} 条）
              </option>
            ))}
          </select>

          {currentEdition.email_html && (
            <button
              onClick={() => setPreviewHtml(currentEdition.email_html)}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#E2DED5] bg-white px-3.5 py-1.5 text-xs font-medium text-[#57534E] hover:text-[#1C1917] hover:border-[#1C1917] transition cursor-pointer"
            >
              <Eye className="w-3.5 h-3.5" />
              邮件原样
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            onClick={() => setActiveTopic("all")}
            className={`rounded-full px-3 py-1 text-xs font-medium transition cursor-pointer ${
              activeTopic === "all"
                ? "bg-[#1C1917] text-[#FAF9F6]"
                : "bg-white border border-[#E7E4DC] text-[#57534E] hover:text-[#1C1917]"
            }`}
          >
            全部
          </button>
          {topics.map((t) => (
            <button
              key={t.slug}
              onClick={() => setActiveTopic(t.slug)}
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium transition cursor-pointer ${
                activeTopic === t.slug
                  ? "bg-[#1C1917] text-[#FAF9F6]"
                  : "bg-white border border-[#E7E4DC] text-[#57534E] hover:text-[#1C1917]"
              }`}
            >
              <span
                className="w-1.5 h-1.5 rounded-full"
                style={{ backgroundColor: activeTopic === t.slug ? "#FAF9F6" : t.accent_color }}
              />
              {t.name.split(" · ")[0]}
            </button>
          ))}
          <button
            onClick={() => setActiveTopic("bookmarks")}
            className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-medium transition cursor-pointer ${
              activeTopic === "bookmarks"
                ? "bg-[#1C1917] text-[#FAF9F6]"
                : "bg-white border border-[#E7E4DC] text-[#57534E] hover:text-[#1C1917]"
            }`}
          >
            <Bookmark className="w-3 h-3" />
            收藏 ({bookmarks.length})
          </button>
        </div>
      </div>

      {/* Main Reading Sheet */}
      <article className="rounded-2xl border border-[#E7E4DC] bg-white px-6 py-8 sm:px-10 sm:py-10 shadow-[0_2px_16px_rgba(28,25,23,0.03)]">
        {activeTopic === "bookmarks" ? (
          <header className="pb-6 border-b border-[#EFECE5]">
            <div className="text-[11px] font-semibold tracking-[0.2em] uppercase text-[#8C857B]">
              SAVED COLLECTION
            </div>
            <h1 className="mt-2 font-editorial text-2xl sm:text-3xl font-semibold text-[#1C1917]">
              我的收藏夹
            </h1>
            <p className="mt-1.5 text-sm text-[#78716C]">
              共 {bookmarks.length} 条已收藏的精选资讯与顶刊文献
            </p>
          </header>
        ) : (
          <>
            {/* Editorial Masthead */}
            <header className="pb-6 border-b border-[#EFECE5]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-semibold tracking-[0.2em] uppercase text-[#8C857B]">
                  ISSUE #{String(currentEdition.edition_number).padStart(2, "0")} · {formatCnDate(currentEdition.edition_date)}
                </span>
                <span className="inline-flex items-center gap-1 text-xs text-[#8C857B]">
                  <Clock className="w-3.5 h-3.5" />
                  约 {currentEdition.reading_minutes} 分钟阅读 · {currentEdition.item_count} 条精选
                </span>
              </div>
              <h1 className="mt-2.5 font-editorial text-2xl sm:text-3xl font-semibold tracking-tight text-[#1C1917]">
                今日精选简报
              </h1>
            </header>

            {/* TL;DR Overview */}
            {currentEdition.overview?.length > 0 && activeTopic === "all" && (
              <section className="mt-6 rounded-xl border border-[#ECE7DF] bg-[#FAF8F4] px-5 py-4">
                <div className="text-[11px] font-bold tracking-[0.16em] uppercase text-[#78716C] mb-2.5">
                  今日速览 · TL;DR
                </div>
                <ul className="space-y-2 text-[14.5px] leading-relaxed text-[#44403C]">
                  {currentEdition.overview.map((bullet, idx) => (
                    <li key={idx} className="flex items-start gap-2.5">
                      <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-[#A8A29E]" />
                      <span>
                        <RichText text={bullet} />
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </>
        )}

        {/* Items List */}
        {loadingEdition ? (
          <div className="py-16 text-center text-sm text-[#8C857B]">正在加载本期内容...</div>
        ) : groupedSections.length === 0 ? (
          <div className="py-16 text-center text-sm text-[#8C857B]">
            当前筛选条件下暂无条目。
          </div>
        ) : (
          <div className="mt-8 space-y-10">
            {groupedSections.map((section) => (
              <section key={section.slug}>
                <div className="flex items-center justify-between pb-2.5 border-b-[1.5px] border-[#1C1917]">
                  <div className="flex items-center gap-2">
                    <span
                      className="w-2 h-2 rounded-[2px]"
                      style={{ backgroundColor: section.color }}
                    />
                    <h2 className="text-[15px] font-bold tracking-wide text-[#1C1917]">
                      {section.name}
                    </h2>
                  </div>
                  <span className="text-xs text-[#A8A29E]">{section.items.length} 条</span>
                </div>

                <div className={section.isJournal ? "mt-4 space-y-4" : "divide-y divide-[#F0EDE6]"}>
                  {section.items.map((item) =>
                    item.is_journal ? (
                      <div
                        key={item.id}
                        className="rounded-xl border border-[#EAE3D9] border-l-[3px] border-l-[#8B2635] bg-[#FCFAF7] p-5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                          <span className="inline-block rounded bg-[#F4E8EA] px-2.5 py-0.5 text-[11.5px] font-semibold text-[#8B2635]">
                            {item.journal_meta?.journal || item.source_name}
                            {item.journal_meta?.study_type
                              ? ` · ${item.journal_meta.study_type}`
                              : ""}
                          </span>
                          <ItemActions
                            item={item}
                            onBookmark={() => toggleBookmark(item)}
                            onFeedback={(v) => setFeedback(item, v)}
                          />
                        </div>

                        <a
                          href={item.url}
                          target="_blank"
                          rel="noreferrer"
                          className="group inline-flex items-baseline gap-1 font-semibold text-[16px] leading-snug text-[#1C1917] hover:text-[#8B2635] transition"
                        >
                          <span>{item.title}</span>
                          <ArrowUpRight className="w-3.5 h-3.5 shrink-0 opacity-40 group-hover:opacity-100 transition" />
                        </a>

                        {item.original_title && item.original_title !== item.title && (
                          <p className="mt-1 text-xs italic text-[#78716C] leading-relaxed">
                            {item.original_title}
                          </p>
                        )}

                        <p className="mt-3 text-[14.5px] leading-[1.78] text-[#44403C]">
                          <RichText text={item.summary} />
                        </p>

                        {item.journal_meta?.key_data && (
                          <div className="mt-3 rounded-lg border border-[#ECE7DF] bg-white px-3.5 py-2 text-xs leading-relaxed text-[#44403C]">
                            <span className="font-semibold text-[#8B2635] mr-1.5">核心数据</span>
                            <RichText text={item.journal_meta.key_data} />
                          </div>
                        )}

                        {item.why_it_matters && (
                          <p className="mt-2.5 text-[13px] text-[#57534E]">
                            <span className="font-medium text-[#44403C]">研究意义：</span>
                            <RichText text={item.why_it_matters} />
                          </p>
                        )}

                        <div className="mt-3 flex items-center gap-3 text-xs">
                          <a
                            href={item.url}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 font-semibold text-[#8B2635] hover:underline"
                          >
                            原文链接{item.journal_meta?.doi ? " (DOI)" : ""}
                            <ExternalLink className="w-3 h-3" />
                          </a>
                          {item.journal_meta?.pmid && (
                            <a
                              href={`https://pubmed.ncbi.nlm.nih.gov/${item.journal_meta.pmid}/`}
                              target="_blank"
                              rel="noreferrer"
                              className="text-[#78716C] hover:text-[#1C1917] hover:underline"
                            >
                              PubMed
                            </a>
                          )}
                        </div>
                      </div>
                    ) : (
                      <div key={item.id} className="py-5 first:pt-4">
                        <div className="flex items-center justify-between gap-2 mb-1.5">
                          <div className="flex items-center gap-2 text-xs text-[#78716C]">
                            <span
                              className="w-1.5 h-1.5 rounded-full"
                              style={{ backgroundColor: section.color }}
                            />
                            <span className="font-medium text-[#57534E]">{item.source_name}</span>
                          </div>
                          <ItemActions
                            item={item}
                            onBookmark={() => toggleBookmark(item)}
                            onFeedback={(v) => setFeedback(item, v)}
                          />
                        </div>

                        <a
                          href={item.url}
                          target="_blank"
                          rel="noreferrer"
                          className="group inline-flex items-baseline gap-1 text-[16.5px] font-semibold leading-snug text-[#1C1917] hover:opacity-75 transition"
                        >
                          <span>{item.title}</span>
                          <ArrowUpRight className="w-3.5 h-3.5 shrink-0 opacity-35 group-hover:opacity-100 transition" />
                        </a>

                        {item.original_title && item.original_title !== item.title && (
                          <p className="mt-1 text-xs italic text-[#8C857B] leading-relaxed">
                            {item.original_title}
                          </p>
                        )}

                        <p className="mt-2 text-[14.5px] leading-[1.78] text-[#44403C]">
                          <RichText text={item.summary} />
                        </p>

                        {item.why_it_matters && (
                          <div className="mt-3 rounded-lg bg-[#FAF8F4] px-3.5 py-2 text-[13px] leading-relaxed text-[#57534E]">
                            <span
                              className="font-semibold mr-1.5"
                              style={{ color: section.color }}
                            >
                              值得关注
                            </span>
                            <RichText text={item.why_it_matters} />
                          </div>
                        )}

                        {item.extra_sources?.length > 0 && (
                          <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-xs text-[#A8A29E]">
                            <span>综合来源：</span>
                            {item.extra_sources.map((src, i) => (
                              <a
                                key={i}
                                href={src.url}
                                target="_blank"
                                rel="noreferrer"
                                className="text-[#78716C] underline decoration-[#D6D2C8] hover:text-[#1C1917]"
                              >
                                {src.name}
                              </a>
                            ))}
                          </div>
                        )}
                      </div>
                    ),
                  )}
                </div>
              </section>
            ))}
          </div>
        )}
      </article>

      {/* Email Original HTML Preview Modal */}
      {previewHtml && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-xs p-4"
          onClick={() => setPreviewHtml(null)}
        >
          <div
            className="flex flex-col w-full max-w-2xl h-[85vh] rounded-2xl bg-white border border-[#E7E4DC] overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#EFECE5] bg-[#FAF9F6]">
              <span className="text-sm font-semibold text-[#1C1917]">
                邮件原样预览（Issue #{String(currentEdition.edition_number).padStart(2, "0")}）
              </span>
              <button
                onClick={() => setPreviewHtml(null)}
                className="rounded-full p-1 text-[#78716C] hover:bg-[#EFECE5] hover:text-[#1C1917] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <iframe
              title="Email Preview"
              srcDoc={previewHtml}
              sandbox="allow-popups allow-popups-to-escape-sandbox"
              className="flex-1 w-full bg-[#F5F3EE]"
            />
          </div>
        </div>
      )}
    </div>
  );
}

function ItemActions({
  item,
  onBookmark,
  onFeedback,
}: {
  item: DigestItem;
  onBookmark: () => void;
  onFeedback: (v: "up" | "down") => void;
}) {
  return (
    <div className="flex items-center gap-1">
      <button
        onClick={onBookmark}
        title={item.bookmarked ? "取消收藏" : "收藏"}
        className={`rounded-full p-1.5 transition cursor-pointer ${
          item.bookmarked
            ? "text-[#9C5A2B] bg-[#FAF0E6]"
            : "text-[#A8A29E] hover:text-[#1C1917] hover:bg-[#F4F1EA]"
        }`}
      >
        <Bookmark className="w-3.5 h-3.5" fill={item.bookmarked ? "currentColor" : "none"} />
      </button>
      <button
        onClick={() => onFeedback("up")}
        title="多推这类内容"
        className={`rounded-full p-1.5 transition cursor-pointer ${
          item.feedback === "up"
            ? "text-[#2F6F4E] bg-[#EAF4EE]"
            : "text-[#A8A29E] hover:text-[#2F6F4E] hover:bg-[#F4F1EA]"
        }`}
      >
        <ThumbsUp className="w-3.5 h-3.5" />
      </button>
      <button
        onClick={() => onFeedback("down")}
        title="少推这类内容"
        className={`rounded-full p-1.5 transition cursor-pointer ${
          item.feedback === "down"
            ? "text-[#991B1B] bg-[#FDF2F2]"
            : "text-[#A8A29E] hover:text-[#991B1B] hover:bg-[#F4F1EA]"
        }`}
      >
        <ThumbsDown className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}
