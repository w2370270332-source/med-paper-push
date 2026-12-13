"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Loader2, Lock } from "lucide-react";
import { createClient } from "@/lib/supabase";

export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    const supabase = createClient();
    const { error: authErr } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    setLoading(false);
    if (authErr) {
      setError("邮箱或密码不正确，请重试。");
      return;
    }
    router.push("/digest");
    router.refresh();
  };

  return (
    <main className="min-h-screen flex items-center justify-center px-4 py-12 bg-[#FAF9F6]">
      <div className="w-full max-w-sm">
        <div className="mb-8 text-center">
          <div className="inline-flex items-center gap-2 text-[11px] font-semibold tracking-[0.22em] uppercase text-[#8C857B] mb-3">
            <span className="w-1.5 h-1.5 rounded-full bg-[#1C1917]" />
            Personal Intelligence
          </div>
          <h1 className="font-editorial text-3xl font-semibold tracking-tight text-[#1C1917]">
            Daily Briefing
          </h1>
          <p className="mt-2 text-sm text-[#78716C]">
            私人全网精选简报 · 仅限本人访问
          </p>
        </div>

        <form
          onSubmit={handleSubmit}
          className="bg-white border border-[#E7E4DC] rounded-2xl p-7 shadow-[0_2px_12px_rgba(28,25,23,0.03)] space-y-5"
        >
          <div>
            <label className="block text-xs font-medium text-[#57534E] mb-1.5">
              账号邮箱
            </label>
            <input
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="w-full rounded-xl border border-[#E7E4DC] bg-[#FAF9F6] px-3.5 py-2.5 text-sm text-[#1C1917] placeholder:text-[#A8A29E] focus:border-[#1C1917] focus:bg-white focus:outline-none transition"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#57534E] mb-1.5">
              密码
            </label>
            <input
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="w-full rounded-xl border border-[#E7E4DC] bg-[#FAF9F6] px-3.5 py-2.5 text-sm text-[#1C1917] placeholder:text-[#A8A29E] focus:border-[#1C1917] focus:bg-white focus:outline-none transition"
            />
          </div>

          {error && (
            <div className="rounded-xl bg-[#FDF2F2] border border-[#F5D0D0] px-3.5 py-2.5 text-xs text-[#991B1B]">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#1C1917] px-4 py-2.5 text-sm font-medium text-[#FAF9F6] hover:bg-[#2E2A27] disabled:opacity-50 transition cursor-pointer"
          >
            {loading ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <>
                进入简报
                <ArrowRight className="w-4 h-4" />
              </>
            )}
          </button>
        </form>

        <div className="mt-6 flex items-center justify-center gap-1.5 text-xs text-[#A8A29E]">
          <Lock className="w-3.5 h-3.5" />
          <span>单人私密空间 · 不开放注册</span>
        </div>
      </div>
    </main>
  );
}
