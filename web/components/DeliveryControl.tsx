"use client";

import { useMemo, useState } from "react";
import {
  Loader2,
  Mail,
  Play,
  Save,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { createClient } from "@/lib/supabase";
import type { DigestEdition, DigestSettings } from "@/lib/types";

const WEEKDAY_OPTS = [
  { label: "一", val: "1" },
  { label: "二", val: "2" },
  { label: "三", val: "3" },
  { label: "四", val: "4" },
  { label: "五", val: "5" },
  { label: "六", val: "6" },
  { label: "日", val: "7" },
];

const STATUS_BADGE: Record<string, { label: string; cls: string }> = {
  sent: { label: "已发送", cls: "bg-[#EAF4EE] text-[#2F6F4E]" },
  draft: { label: "仅存档", cls: "bg-[#F4F1EA] text-[#57534E]" },
  skipped: { label: "已跳过发信", cls: "bg-[#F4F1EA] text-[#57534E]" },
  failed: { label: "发送失败", cls: "bg-[#FDF2F2] text-[#991B1B]" },
};

const DEFAULT_SETTINGS: DigestSettings = {
  id: 1,
  site_title: "Daily Briefing",
  recipient_email: "",
  push_enabled: false,
  push_frequency: "daily",
  push_time: "08:00",
  push_days: ["1", "2", "3", "4", "5"],
  max_items_per_edition: 10,
  summary_style: "balanced",
  lookback_hours: 36,
  max_tavily_calls: 10,
  web_url: "",
};

export function DeliveryControl({
  initialSettings,
  recentEditions,
}: {
  initialSettings: DigestSettings | null;
  recentEditions: DigestEdition[];
}) {
  const [settings, setSettings] = useState<DigestSettings>(
    initialSettings || DEFAULT_SETTINGS,
  );
  const [saving, setSaving] = useState(false);
  const [triggering, setTriggering] = useState<"full" | "draft" | null>(null);
  const [testingEmail, setTestingEmail] = useState(false);
  const [banner, setBanner] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const supabase = useMemo(() => createClient(), []);

  const showBanner = (type: "ok" | "err", text: string) => {
    setBanner({ type, text });
  };

  const handleSave = async () => {
    setSaving(true);
    setBanner(null);
    const { error } = await supabase.from("digest_settings").upsert(
      {
        ...settings,
        id: 1,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "id" },
    );
    setSaving(false);
    if (error) {
      showBanner("err", `保存失败：${error.message}`);
    } else {
      showBanner("ok", "推送设置已保存。");
    }
  };

  const handleTrigger = async (noEmail: boolean) => {
    setTriggering(noEmail ? "draft" : "full");
    setBanner(null);
    try {
      const resp = await fetch("/api/trigger", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ noEmail }),
      });
      const data = await resp.json();
      if (data.ok) {
        showBanner("ok", data.message);
      } else {
        showBanner("err", data.error || "触发失败");
      }
    } catch (e: unknown) {
      showBanner("err", e instanceof Error ? e.message : "网络请求失败");
    } finally {
      setTriggering(null);
    }
  };

  const handleTestEmail = async () => {
    setTestingEmail(true);
    setBanner(null);
    try {
      const resp = await fetch("/api/test-email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: settings.recipient_email }),
      });
      const data = await resp.json();
      if (data.ok) {
        showBanner("ok", data.message);
      } else {
        showBanner("err", data.error || "发送测试邮件失败");
      }
    } catch (e: unknown) {
      showBanner("err", e instanceof Error ? e.message : "网络请求失败");
    } finally {
      setTestingEmail(false);
    }
  };

  const toggleDay = (val: string) => {
    const exists = settings.push_days.includes(val);
    const next = exists
      ? settings.push_days.filter((d) => d !== val)
      : [...settings.push_days, val].sort();
    setSettings({ ...settings, push_days: next });
  };

  return (
    <div className="mx-auto max-w-3xl space-y-8">
      <div>
        <div className="text-[11px] font-semibold tracking-[0.2em] uppercase text-[#8C857B]">
          DELIVERY &amp; AUTOMATION
        </div>
        <h1 className="mt-1 font-editorial text-2xl font-semibold text-[#1C1917]">
          推送与运行控制
        </h1>
        <p className="mt-1 text-sm text-[#78716C]">
          配置邮件投递节奏、总结深度、额度安全上限，或随时手动触发一期简报。
        </p>
      </div>

      {banner && (
        <div
          className={`rounded-xl border px-4 py-3 text-sm ${
            banner.type === "ok"
              ? "border-[#CDE6D7] bg-[#F2FAF5] text-[#22543D]"
              : "border-[#F5D0D0] bg-[#FDF2F2] text-[#991B1B]"
          }`}
        >
          {banner.text}
        </div>
      )}

      {/* Instant Actions Card */}
      <section className="rounded-2xl border border-[#E7E4DC] bg-white p-6">
        <div className="flex items-center gap-2 mb-1">
          <Sparkles className="w-4 h-4 text-[#9C5A2B]" />
          <h2 className="text-sm font-semibold text-[#1C1917]">即时操作</h2>
        </div>
        <p className="text-xs text-[#78716C] mb-4">
          手动触发不受定时开关限制。测试邮箱排版可直接发一封样式测试邮件，不消耗搜索或大模型额度。
        </p>
        <div className="flex flex-wrap gap-2.5">
          <button
            type="button"
            disabled={triggering !== null}
            onClick={() => handleTrigger(false)}
            className="inline-flex items-center gap-1.5 rounded-full bg-[#1C1917] px-4 py-2 text-xs font-medium text-[#FAF9F6] hover:bg-[#2E2A27] disabled:opacity-50 transition cursor-pointer"
          >
            {triggering === "full" ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Play className="w-3.5 h-3.5" />
            )}
            立即抓取并推送邮件
          </button>

          <button
            type="button"
            disabled={triggering !== null}
            onClick={() => handleTrigger(true)}
            className="inline-flex items-center gap-1.5 rounded-full border border-[#D6D2C8] bg-white px-4 py-2 text-xs font-medium text-[#1C1917] hover:bg-[#F4F1EA] disabled:opacity-50 transition cursor-pointer"
          >
            {triggering === "draft" ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Play className="w-3.5 h-3.5" />
            )}
            仅生成网页简报（不发信）
          </button>

          <button
            type="button"
            disabled={testingEmail}
            onClick={handleTestEmail}
            className="inline-flex items-center gap-1.5 rounded-full border border-[#D6D2C8] bg-white px-4 py-2 text-xs font-medium text-[#57534E] hover:text-[#1C1917] hover:bg-[#F4F1EA] disabled:opacity-50 transition cursor-pointer"
          >
            {testingEmail ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Mail className="w-3.5 h-3.5" />
            )}
            发送样式测试邮件
          </button>
        </div>
      </section>

      {/* Main Settings Form */}
      <section className="rounded-2xl border border-[#E7E4DC] bg-white p-6 space-y-6">
        {/* Master switch */}
        <div className="flex items-center justify-between pb-5 border-b border-[#EFECE5]">
          <div>
            <div className="flex items-center gap-2">
              <span className="text-sm font-semibold text-[#1C1917]">定时自动推送</span>
              <span
                className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                  settings.push_enabled
                    ? "bg-[#EAF4EE] text-[#2F6F4E]"
                    : "bg-[#F4F1EA] text-[#78716C]"
                }`}
              >
                {settings.push_enabled ? "已开启" : "已暂停"}
              </span>
            </div>
            <p className="mt-0.5 text-xs text-[#78716C]">
              关闭时定时工作流不会自动抓取或发信（仍支持上方手动触发）。
            </p>
          </div>
          <label className="relative inline-flex items-center cursor-pointer">
            <input
              type="checkbox"
              checked={settings.push_enabled}
              onChange={(e) => setSettings({ ...settings, push_enabled: e.target.checked })}
              className="sr-only peer"
            />
            <div className="w-11 h-6 bg-[#E7E4DC] rounded-full peer peer-checked:bg-[#1C1917] after:content-[''] after:absolute after:top-0.5 after:left-0.5 after:bg-white after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:after:translate-x-5" />
          </label>
        </div>

        {/* Basic Info */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-[#57534E] mb-1.5">
              收件邮箱
            </label>
            <input
              type="email"
              value={settings.recipient_email}
              onChange={(e) => setSettings({ ...settings, recipient_email: e.target.value })}
              placeholder="your_email@qq.com"
              className="w-full rounded-xl border border-[#E7E4DC] bg-[#FAF9F6] px-3.5 py-2 text-sm focus:border-[#1C1917] focus:bg-white focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#57534E] mb-1.5">
              刊物名称
            </label>
            <input
              type="text"
              value={settings.site_title}
              onChange={(e) => setSettings({ ...settings, site_title: e.target.value })}
              placeholder="Daily Briefing"
              className="w-full rounded-xl border border-[#E7E4DC] bg-[#FAF9F6] px-3.5 py-2 text-sm focus:border-[#1C1917] focus:bg-white focus:outline-none"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-[#57534E] mb-1.5">
            网页存档地址（展示在邮件底部按钮）
          </label>
          <input
            type="url"
            value={settings.web_url}
            onChange={(e) => setSettings({ ...settings, web_url: e.target.value })}
            placeholder="https://your-app.vercel.app"
            className="w-full rounded-xl border border-[#E7E4DC] bg-[#FAF9F6] px-3.5 py-2 text-sm focus:border-[#1C1917] focus:bg-white focus:outline-none"
          />
        </div>

        {/* Cadence */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-[#EFECE5]">
          <div>
            <label className="block text-xs font-medium text-[#57534E] mb-1.5">
              推送频率
            </label>
            <div className="flex gap-2">
              {[
                { val: "daily", label: "每天" },
                { val: "weekdays", label: "自定义日" },
                { val: "weekly", label: "每周" },
              ].map((opt) => (
                <button
                  key={opt.val}
                  type="button"
                  onClick={() =>
                    setSettings({
                      ...settings,
                      push_frequency: opt.val as DigestSettings["push_frequency"],
                    })
                  }
                  className={`flex-1 rounded-xl border py-2 text-xs font-medium transition cursor-pointer ${
                    settings.push_frequency === opt.val
                      ? "border-[#1C1917] bg-[#1C1917] text-[#FAF9F6]"
                      : "border-[#E7E4DC] bg-[#FAF9F6] text-[#57534E] hover:text-[#1C1917]"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#57534E] mb-1.5">
              推送时间（北京时间）
            </label>
            <input
              type="time"
              value={settings.push_time}
              onChange={(e) => setSettings({ ...settings, push_time: e.target.value })}
              className="w-full rounded-xl border border-[#E7E4DC] bg-[#FAF9F6] px-3.5 py-2 text-sm focus:border-[#1C1917] focus:bg-white focus:outline-none"
            />
          </div>
        </div>

        {settings.push_frequency !== "daily" && (
          <div>
            <label className="block text-xs font-medium text-[#57534E] mb-1.5">
              选择推送星期
            </label>
            <div className="flex gap-2">
              {WEEKDAY_OPTS.map((d) => {
                const active = settings.push_days.includes(d.val);
                return (
                  <button
                    key={d.val}
                    type="button"
                    onClick={() => toggleDay(d.val)}
                    className={`w-9 h-9 rounded-full text-xs font-medium transition cursor-pointer ${
                      active
                        ? "bg-[#1C1917] text-[#FAF9F6]"
                        : "bg-[#FAF9F6] border border-[#E7E4DC] text-[#57534E]"
                    }`}
                  >
                    {d.label}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Style & Quota Guard */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2 border-t border-[#EFECE5]">
          <div>
            <label className="block text-xs font-medium text-[#57534E] mb-1.5">
              总结篇幅风格
            </label>
            <select
              value={settings.summary_style}
              onChange={(e) =>
                setSettings({
                  ...settings,
                  summary_style: e.target.value as DigestSettings["summary_style"],
                })
              }
              className="w-full rounded-xl border border-[#E7E4DC] bg-[#FAF9F6] px-3 py-2 text-sm focus:border-[#1C1917] focus:outline-none"
            >
              <option value="concise">精炼速览（2 句）</option>
              <option value="balanced">均衡标准（2–3 句）</option>
              <option value="deep">深度拆解（3–4 句）</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#57534E] mb-1.5">
              单期精选条数上限
            </label>
            <input
              type="number"
              min={4}
              max={20}
              value={settings.max_items_per_edition}
              onChange={(e) =>
                setSettings({
                  ...settings,
                  max_items_per_edition: Math.max(4, Math.min(20, Number(e.target.value) || 10)),
                })
              }
              className="w-full rounded-xl border border-[#E7E4DC] bg-[#FAF9F6] px-3.5 py-2 text-sm focus:border-[#1C1917] focus:bg-white focus:outline-none"
            />
          </div>

          <div>
            <label className="flex items-center gap-1 text-xs font-medium text-[#57534E] mb-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-[#2F6F4E]" />
              Tavily 单次调用硬上限
            </label>
            <input
              type="number"
              min={0}
              max={15}
              value={settings.max_tavily_calls}
              onChange={(e) =>
                setSettings({
                  ...settings,
                  max_tavily_calls: Math.max(0, Math.min(15, Number(e.target.value) || 0)),
                })
              }
              className="w-full rounded-xl border border-[#E7E4DC] bg-[#FAF9F6] px-3.5 py-2 text-sm focus:border-[#1C1917] focus:bg-white focus:outline-none"
            />
          </div>
        </div>

        <div className="flex justify-end pt-2">
          <button
            type="button"
            disabled={saving}
            onClick={handleSave}
            className="inline-flex items-center gap-1.5 rounded-full bg-[#1C1917] px-5 py-2 text-xs font-medium text-[#FAF9F6] hover:bg-[#2E2A27] disabled:opacity-50 transition cursor-pointer"
          >
            {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
            {saving ? "保存中..." : "保存配置"}
          </button>
        </div>
      </section>

      {/* Recent Runs History */}
      <section>
        <h2 className="text-sm font-semibold text-[#1C1917] mb-3">最近生成记录</h2>
        <div className="rounded-2xl border border-[#E7E4DC] bg-white divide-y divide-[#F0EDE6]">
          {recentEditions.length === 0 ? (
            <div className="p-8 text-center text-xs text-[#A8A29E]">暂无运行记录</div>
          ) : (
            recentEditions.map((ed) => {
              const badge = STATUS_BADGE[ed.email_status] || STATUS_BADGE.draft;
              return (
                <div key={ed.id} className="px-5 py-3.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <span className="font-mono font-semibold text-[#1C1917]">
                        #{String(ed.edition_number).padStart(2, "0")}
                      </span>
                      <span className="text-[#57534E]">{ed.edition_date}</span>
                      <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${badge.cls}`}>
                        {badge.label}
                      </span>
                    </div>
                    <div className="flex items-center gap-4 text-[#8C857B]">
                      <span>精选 {ed.item_count} 条</span>
                      {typeof ed.stats?.tavily_calls === "number" && (
                        <span>Tavily {ed.stats.tavily_calls} 次</span>
                      )}
                      {ed.sent_to && <span className="hidden sm:inline">{ed.sent_to}</span>}
                    </div>
                  </div>
                  {ed.email_error && (
                    <div className="mt-2 rounded-lg bg-[#FDF2F2] border border-[#F5D0D0] px-3 py-1.5 text-[11.5px] text-[#991B1B] break-all">
                      失败原因：{ed.email_error}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </section>
    </div>
  );
}
