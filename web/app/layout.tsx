import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Daily Briefing · 个人全网精选简报",
  description: "AI 与科技、营养学前沿、咖啡领域及顶刊文献的个人每日整合简报",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="zh-CN">
      <body className="min-h-screen bg-[#FAF9F6] text-[#1C1917] selection:bg-[#1C1917] selection:text-[#FAF9F6]">
        {children}
      </body>
    </html>
  );
}
