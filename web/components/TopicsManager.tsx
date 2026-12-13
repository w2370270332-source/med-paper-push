"use client";

import { useMemo, useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronUp,
  Plus,
  Rss,
  Save,
  Trash2,
  X,
} from "lucide-react";
import { createClient } from "@/lib/supabase";
import type { DigestSource, DigestTopic } from "@/lib/types";

const PALETTE = [
  "#3B5BDB", // AI Indigo
  "#2F6F4E", // Nutrition Moss
  "#9C5A2B", // Coffee Caramel
  "#8B2635", // Journal Burgundy
  "#475569", // Slate
  "#7C3AED", // Violet
];

function TagInput({
  label,
  hint,
  tags,
  placeholder,
  onChange,
}: {
  label: string;
  hint?: string;
  tags: string[];
  placeholder: string;
  onChange: (next: string[]) => void;
}) {
  const [draft, setDraft] = useState("");

  const addTag = () => {
    const val = draft.trim();
    if (!val || tags.includes(val)) {
      setDraft("");
      return;
    }
    onChange([...tags, val]);
    setDraft("");
  };

  return (
    <div>
      <div className="flex items-baseline justify-between mb-1.5">
        <label className="text-xs font-medium text-[#57534E]">{label}</label>
        {hint && <span className="text-[11px] text-[#A8A29E]">{hint}</span>}
      </div>
      <div className="flex flex-wrap gap-1.5 mb-2">
        {tags.map((tag) => (
          <span
            key={tag}
            className="inline-flex items-center gap-1 rounded-full border border-[#E7E4DC] bg-[#FAF9F6] px-2.5 py-0.5 text-xs text-[#44403C]"
          >
            {tag}
            <button
              type="button"
              onClick={() => onChange(tags.filter((t) => t !== tag))}
              className="text-[#A8A29E] hover:text-[#1C1917] cursor-pointer"
            >
              <X className="w-3 h-3" />
            </button>
          </span>
        ))}
      </div>
      <div className="flex gap-2">
        <input
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              addTag();
            }
          }}
          placeholder={placeholder}
          className="flex-1 rounded-xl border border-[#E7E4DC] bg-[#FAF9F6] px-3 py-1.5 text-xs text-[#1C1917] placeholder:text-[#A8A29E] focus:border-[#1C1917] focus:bg-white focus:outline-none"
        />
        <button
          type="button"
          onClick={addTag}
          className="rounded-xl border border-[#E7E4DC] bg-white px-3 py-1.5 text-xs font-medium text-[#57534E] hover:text-[#1C1917] hover:border-[#1C1917] transition cursor-pointer"
        >
          添加
        </button>
      </div>
    </div>
  );
}

export function TopicsManager({
  initialTopics,
  initialSources,
}: {
  initialTopics: DigestTopic[];
  initialSources: DigestSource[];
}) {
  const [topics, setTopics] = useState<DigestTopic[]>(initialTopics);
  const [sources, setSources] = useState<DigestSource[]>(initialSources);
  const [expandedId, setExpandedId] = useState<string>(initialTopics[0]?.id || "");
  const [savingId, setSavingId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // New RSS source form
  const [newSrcName, setNewSrcName] = useState("");
  const [newSrcUrl, setNewSrcUrl] = useState("");
  const [newSrcTopicId, setNewSrcTopicId] = useState(initialTopics[0]?.id || "");
  const [addingSrc, setAddingSrc] = useState(false);

  // New Topic form
  const [showNewTopic, setShowNewTopic] = useState(false);
  const [newTopicName, setNewTopicName] = useState("");
  const [newTopicKind, setNewTopicKind] = useState<"general" | "journal">("general");

  const supabase = useMemo(() => createClient(), []);
  const topicNameMap = useMemo(() => {
    const m: Record<string, { name: string; color: string }> = {};
    for (const t of topics) m[t.id] = { name: t.name, color: t.accent_color };
    return m;
  }, [topics]);

  const flash = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2600);
  };

  const updateLocalTopic = (id: string, patch: Partial<DigestTopic>) => {
    setTopics((prev) => prev.map((t) => (t.id === id ? { ...t, ...patch } : t)));
  };

  const saveTopic = async (topic: DigestTopic) => {
    setSavingId(topic.id);
    const { error } = await supabase
      .from("digest_topics")
      .update({
        name: topic.name,
        accent_color: topic.accent_color,
        description: topic.description,
        search_queries: topic.search_queries,
        keywords: topic.keywords,
        exclude_keywords: topic.exclude_keywords,
        journals: topic.journals,
        max_items: topic.max_items,
        enabled: topic.enabled,
        updated_at: new Date().toISOString(),
      })
      .eq("id", topic.id);
    setSavingId(null);
    if (error) {
      flash(`保存失败：${error.message}`);
    } else {
      flash(`已保存「${topic.name}」`);
    }
  };

  const createTopic = async () => {
    const name = newTopicName.trim();
    if (!name) return;
    const slug = `topic-${Date.now().toString(36)}`;
    const { data, error } = await supabase
      .from("digest_topics")
      .insert({
        slug,
        name,
        kind: newTopicKind,
        accent_color: PALETTE[topics.length % PALETTE.length],
        description: "",
        search_queries: [],
        keywords: [],
        exclude_keywords: [],
        journals: [],
        max_items: 3,
        sort_order: topics.length + 1,
        enabled: true,
      })
      .select("*")
      .single();
    if (error) {
      flash(`创建失败：${error.message}`);
      return;
    }
    const created = data as DigestTopic;
    setTopics((prev) => [...prev, created]);
    setExpandedId(created.id);
    setNewTopicName("");
    setShowNewTopic(false);
    flash(`已新增主题「${name}」`);
  };

  const deleteTopic = async (topic: DigestTopic) => {
    if (!confirm(`确定删除主题「${topic.name}」吗？`)) return;
    const { error } = await supabase.from("digest_topics").delete().eq("id", topic.id);
    if (!error) {
      setTopics((prev) => prev.filter((t) => t.id !== topic.id));
      flash(`已删除「${topic.name}」`);
    }
  };

  const addSource = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSrcName.trim() || !newSrcUrl.trim()) return;
    setAddingSrc(true);
    const { data, error } = await supabase
      .from("digest_sources")
      .insert({
        topic_id: newSrcTopicId || null,
        name: newSrcName.trim(),
        source_type: "rss",
        url: newSrcUrl.trim(),
        language: "en",
        enabled: true,
      })
      .select("*")
      .single();
    setAddingSrc(false);
    if (error) {
      flash(`添加失败：${error.message}`);
      return;
    }
    setSources((prev) => [data as DigestSource, ...prev]);
    setNewSrcName("");
    setNewSrcUrl("");
    flash("已添加 RSS 信源");
  };

  const toggleSource = async (src: DigestSource) => {
    const nextVal = !src.enabled;
    setSources((prev) => prev.map((s) => (s.id === src.id ? { ...s, enabled: nextVal } : s)));
    await supabase.from("digest_sources").update({ enabled: nextVal }).eq("id", src.id);
  };

  const removeSource = async (src: DigestSource) => {
    setSources((prev) => prev.filter((s) => s.id !== src.id));
    await supabase.from("digest_sources").delete().eq("id", src.id);
    flash(`已移除「${src.name}」`);
  };

  return (
    <div className="mx-auto max-w-3xl space-y-10">
      {toast && (
        <div className="fixed bottom-6 right-6 z-50 inline-flex items-center gap-2 rounded-full bg-[#1C1917] px-4 py-2 text-xs font-medium text-[#FAF9F6] shadow-lg">
          <Check className="w-3.5 h-3.5 text-[#86EFAC]" />
          {toast}
        </div>
      )}

      {/* Topics Section */}
      <section>
        <div className="flex items-end justify-between mb-5">
          <div>
            <div className="text-[11px] font-semibold tracking-[0.2em] uppercase text-[#8C857B]">
              TOPICS &amp; INTERESTS
            </div>
            <h1 className="mt-1 font-editorial text-2xl font-semibold text-[#1C1917]">
              我的关注主题
            </h1>
            <p className="mt-1 text-sm text-[#78716C]">
              用自然语言告诉 AI 你想看什么，它会在每次全网检索与顶刊抓取时据此筛选整合。
            </p>
          </div>
          <button
            onClick={() => setShowNewTopic((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-full bg-[#1C1917] px-4 py-2 text-xs font-medium text-[#FAF9F6] hover:bg-[#2E2A27] transition cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            新建主题
          </button>
        </div>

        {showNewTopic && (
          <div className="mb-4 rounded-2xl border border-[#1C1917] bg-white p-5 flex flex-col sm:flex-row gap-3 items-stretch sm:items-center">
            <input
              type="text"
              value={newTopicName}
              onChange={(e) => setNewTopicName(e.target.value)}
              placeholder="主题名称，例如：设计美学 / 量化投资"
              className="flex-1 rounded-xl border border-[#E7E4DC] bg-[#FAF9F6] px-3.5 py-2 text-sm focus:border-[#1C1917] focus:bg-white focus:outline-none"
            />
            <select
              value={newTopicKind}
              onChange={(e) => setNewTopicKind(e.target.value as "general" | "journal")}
              className="rounded-xl border border-[#E7E4DC] bg-[#FAF9F6] px-3 py-2 text-sm focus:outline-none"
            >
              <option value="general">全网资讯</option>
              <option value="journal">顶刊文献</option>
            </select>
            <button
              onClick={createTopic}
              className="rounded-xl bg-[#1C1917] px-4 py-2 text-sm font-medium text-[#FAF9F6] hover:bg-[#2E2A27] cursor-pointer"
            >
              确认创建
            </button>
          </div>
        )}

        <div className="space-y-3">
          {topics.map((topic) => {
            const open = expandedId === topic.id;
            return (
              <div
                key={topic.id}
                className="rounded-2xl border border-[#E7E4DC] bg-white overflow-hidden transition"
              >
                <div
                  onClick={() => setExpandedId(open ? "" : topic.id)}
                  className="flex items-center justify-between px-5 py-4 cursor-pointer hover:bg-[#FCFBF9]"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: topic.enabled ? topic.accent_color : "#D6D2C8" }}
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span
                          className={`font-semibold text-[15px] ${
                            topic.enabled ? "text-[#1C1917]" : "text-[#A8A29E] line-through"
                          }`}
                        >
                          {topic.name}
                        </span>
                        <span className="rounded-full bg-[#F4F1EA] px-2 py-0.5 text-[11px] text-[#78716C]">
                          {topic.kind === "journal" ? "顶刊文献" : "全网资讯"}
                        </span>
                        <span className="text-xs text-[#A8A29E]">
                          每期最多 {topic.max_items} 条
                        </span>
                      </div>
                      {!open && topic.description && (
                        <p className="mt-0.5 text-xs text-[#78716C] truncate max-w-lg">
                          {topic.description}
                        </p>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <label
                      onClick={(e) => e.stopPropagation()}
                      className="relative inline-flex items-center cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={topic.enabled}
                        onChange={(e) => {
                          const next = { ...topic, enabled: e.target.checked };
                          updateLocalTopic(topic.id, { enabled: e.target.checked });
                          saveTopic(next);
                        }}
                        className="sr-only peer"
                      />
                      <div className="w-9 h-5 bg-[#E7E4DC] rounded-full peer peer-checked:bg-[#1C1917] after:content-[''] after:absolute after:top-0.5 after:left-0.5 after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:after:translate-x-4" />
                    </label>
                    {open ? (
                      <ChevronUp className="w-4 h-4 text-[#8C857B]" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-[#8C857B]" />
                    )}
                  </div>
                </div>

                {open && (
                  <div className="border-t border-[#EFECE5] px-5 py-5 space-y-5 bg-[#FDFCFA]">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                      <div className="sm:col-span-2">
                        <label className="block text-xs font-medium text-[#57534E] mb-1.5">
                          主题名称
                        </label>
                        <input
                          type="text"
                          value={topic.name}
                          onChange={(e) => updateLocalTopic(topic.id, { name: e.target.value })}
                          className="w-full rounded-xl border border-[#E7E4DC] bg-white px-3.5 py-2 text-sm focus:border-[#1C1917] focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-[#57534E] mb-1.5">
                          每期上限条数
                        </label>
                        <input
                          type="number"
                          min={1}
                          max={10}
                          value={topic.max_items}
                          onChange={(e) =>
                            updateLocalTopic(topic.id, {
                              max_items: Math.max(1, Math.min(10, Number(e.target.value) || 1)),
                            })
                          }
                          className="w-full rounded-xl border border-[#E7E4DC] bg-white px-3.5 py-2 text-sm focus:border-[#1C1917] focus:outline-none"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-[#57534E] mb-1.5">
                        主题点缀色
                      </label>
                      <div className="flex items-center gap-2">
                        {PALETTE.map((c) => (
                          <button
                            key={c}
                            type="button"
                            onClick={() => updateLocalTopic(topic.id, { accent_color: c })}
                            className={`w-6 h-6 rounded-full cursor-pointer transition ${
                              topic.accent_color === c
                                ? "ring-2 ring-offset-2 ring-[#1C1917]"
                                : "opacity-70 hover:opacity-100"
                            }`}
                            style={{ backgroundColor: c }}
                          />
                        ))}
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-[#57534E] mb-1.5">
                        自然语言兴趣说明（AI 筛选的核心依据）
                      </label>
                      <textarea
                        rows={3}
                        value={topic.description}
                        onChange={(e) =>
                          updateLocalTopic(topic.id, { description: e.target.value })
                        }
                        placeholder="描述你想看什么类型的深度内容，以及希望过滤掉什么噪声..."
                        className="w-full rounded-xl border border-[#E7E4DC] bg-white px-3.5 py-2.5 text-sm leading-relaxed focus:border-[#1C1917] focus:outline-none"
                      />
                    </div>

                    {topic.kind === "journal" ? (
                      <>
                        <TagInput
                          label="监控顶刊名单（PubMed 期刊简称）"
                          hint="仅抓取这些顶刊的新论文"
                          tags={topic.journals}
                          placeholder="输入 PubMed 期刊简称后回车，如 Nat Med / Food Chem"
                          onChange={(journals) => updateLocalTopic(topic.id, { journals })}
                        />
                        <TagInput
                          label="领域过滤关键词"
                          hint="用于确保综合医学顶刊只保留营养/咖啡相关论文"
                          tags={topic.keywords}
                          placeholder="如 nutrition / coffee / microbiome"
                          onChange={(keywords) => updateLocalTopic(topic.id, { keywords })}
                        />
                      </>
                    ) : (
                      <TagInput
                        label="全网搜索查询（Tavily）"
                        hint="建议每个主题保留 2 条（1 英文 + 1 中文）以节省免费额度"
                        tags={topic.search_queries}
                        placeholder="输入搜索短语后回车"
                        onChange={(search_queries) =>
                          updateLocalTopic(topic.id, { search_queries })
                        }
                      />
                    )}

                    <TagInput
                      label="排除词（命中即丢弃）"
                      tags={topic.exclude_keywords}
                      placeholder="输入要屏蔽的词后回车，如 广告 / 团购"
                      onChange={(exclude_keywords) =>
                        updateLocalTopic(topic.id, { exclude_keywords })
                      }
                    />

                    <div className="flex items-center justify-between pt-2 border-t border-[#EFECE5]">
                      <button
                        type="button"
                        onClick={() => deleteTopic(topic)}
                        className="inline-flex items-center gap-1 text-xs text-[#A8A29E] hover:text-[#991B1B] transition cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        删除主题
                      </button>
                      <button
                        type="button"
                        disabled={savingId === topic.id}
                        onClick={() => saveTopic(topic)}
                        className="inline-flex items-center gap-1.5 rounded-full bg-[#1C1917] px-4 py-1.5 text-xs font-medium text-[#FAF9F6] hover:bg-[#2E2A27] disabled:opacity-50 transition cursor-pointer"
                      >
                        <Save className="w-3.5 h-3.5" />
                        {savingId === topic.id ? "保存中..." : "保存更改"}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Curated RSS Sources Section */}
      <section>
        <div className="mb-4">
          <div className="text-[11px] font-semibold tracking-[0.2em] uppercase text-[#8C857B]">
            CURATED FEEDS
          </div>
          <h2 className="mt-1 font-editorial text-2xl font-semibold text-[#1C1917]">
            定向 RSS 信源
          </h2>
          <p className="mt-1 text-sm text-[#78716C]">
            免费、零额度消耗的高信噪比信息源，与全网搜索互补。
          </p>
        </div>

        <form
          onSubmit={addSource}
          className="mb-4 rounded-2xl border border-[#E7E4DC] bg-white p-4 flex flex-col sm:flex-row gap-2.5"
        >
          <input
            type="text"
            required
            value={newSrcName}
            onChange={(e) => setNewSrcName(e.target.value)}
            placeholder="信源名称（如 少数派）"
            className="sm:w-40 rounded-xl border border-[#E7E4DC] bg-[#FAF9F6] px-3 py-2 text-xs focus:border-[#1C1917] focus:bg-white focus:outline-none"
          />
          <input
            type="url"
            required
            value={newSrcUrl}
            onChange={(e) => setNewSrcUrl(e.target.value)}
            placeholder="https://example.com/feed.xml"
            className="flex-1 rounded-xl border border-[#E7E4DC] bg-[#FAF9F6] px-3 py-2 text-xs focus:border-[#1C1917] focus:bg-white focus:outline-none"
          />
          <select
            value={newSrcTopicId}
            onChange={(e) => setNewSrcTopicId(e.target.value)}
            className="sm:w-36 rounded-xl border border-[#E7E4DC] bg-[#FAF9F6] px-2.5 py-2 text-xs focus:outline-none"
          >
            {topics.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
          <button
            type="submit"
            disabled={addingSrc}
            className="inline-flex items-center justify-center gap-1 rounded-xl bg-[#1C1917] px-4 py-2 text-xs font-medium text-[#FAF9F6] hover:bg-[#2E2A27] disabled:opacity-50 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            订阅
          </button>
        </form>

        <div className="rounded-2xl border border-[#E7E4DC] bg-white divide-y divide-[#F0EDE6]">
          {sources.length === 0 ? (
            <div className="p-8 text-center text-xs text-[#A8A29E]">暂无定向 RSS 信源</div>
          ) : (
            sources.map((src) => {
              const tMeta = src.topic_id ? topicNameMap[src.topic_id] : null;
              return (
                <div
                  key={src.id}
                  className="flex items-center justify-between gap-3 px-4 py-3.5 hover:bg-[#FCFBF9]"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <Rss className="w-4 h-4 mt-0.5 text-[#A8A29E] shrink-0" />
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span
                          className={`text-sm font-medium ${
                            src.enabled ? "text-[#1C1917]" : "text-[#A8A29E] line-through"
                          }`}
                        >
                          {src.name}
                        </span>
                        {tMeta && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-[#F4F1EA] px-2 py-0.5 text-[11px] text-[#57534E]">
                            <span
                              className="w-1.5 h-1.5 rounded-full"
                              style={{ backgroundColor: tMeta.color }}
                            />
                            {tMeta.name.split(" · ")[0]}
                          </span>
                        )}
                        {src.last_error && (
                          <span
                            title={src.last_error}
                            className="rounded-full bg-[#FDF2F2] px-2 py-0.5 text-[10.5px] text-[#991B1B]"
                          >
                            上次抓取异常
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-[#A8A29E] truncate max-w-md mt-0.5">
                        {src.url}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2.5 shrink-0">
                    <label className="relative inline-flex items-center cursor-pointer">
                      <input
                        type="checkbox"
                        checked={src.enabled}
                        onChange={() => toggleSource(src)}
                        className="sr-only peer"
                      />
                      <div className="w-8 h-4.5 bg-[#E7E4DC] rounded-full peer peer-checked:bg-[#1C1917] after:content-[''] after:absolute after:top-0.5 after:left-0.5 after:bg-white after:rounded-full after:h-3.5 after:w-3.5 after:transition-all peer-checked:after:translate-x-3.5" />
                    </label>
                    <button
                      onClick={() => removeSource(src)}
                      title="删除"
                      className="rounded-full p-1.5 text-[#A8A29E] hover:text-[#991B1B] hover:bg-[#FDF2F2] transition cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </section>
    </div>
  );
}
