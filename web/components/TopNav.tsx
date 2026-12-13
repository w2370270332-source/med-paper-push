"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { BookOpen, Compass, LogOut, Send } from "lucide-react";
import { createClient } from "@/lib/supabase";

const NAV_ITEMS = [
  { href: "/digest", label: "简报阅读", icon: BookOpen },
  { href: "/topics", label: "兴趣与信源", icon: Compass },
  { href: "/delivery", label: "推送设置", icon: Send },
];

export function TopNav({ siteTitle }: { siteTitle: string }) {
  const pathname = usePathname();
  const router = useRouter();

  const handleSignOut = async () => {
    const supabase = createClient();
    await supabase.auth.signOut();
    router.push("/login");
    router.refresh();
  };

  return (
    <header className="sticky top-0 z-30 border-b border-[#E8E4DC] bg-[#FAF9F6]/88 backdrop-blur-md">
      <div className="mx-auto flex max-w-4xl items-center justify-between px-4 sm:px-6 h-15">
        <Link href="/digest" className="flex items-center gap-2.5 group">
          <span className="w-2 h-2 rounded-full bg-[#1C1917] group-hover:scale-110 transition-transform" />
          <span className="font-editorial text-lg font-semibold tracking-tight text-[#1C1917]">
            {siteTitle || "Daily Briefing"}
          </span>
        </Link>

        <nav className="flex items-center gap-1">
          {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
            const active = pathname === href || pathname.startsWith(href + "/");
            return (
              <Link
                key={href}
                href={href}
                className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-sm transition ${
                  active
                    ? "bg-[#1C1917] text-[#FAF9F6] font-medium"
                    : "text-[#57534E] hover:text-[#1C1917] hover:bg-[#EFECE5]"
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{label}</span>
              </Link>
            );
          })}
        </nav>

        <button
          onClick={handleSignOut}
          title="退出登录"
          className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1.5 text-xs text-[#78716C] hover:text-[#1C1917] hover:bg-[#EFECE5] transition cursor-pointer"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">退出</span>
        </button>
      </div>
    </header>
  );
}
