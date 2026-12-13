import { redirect } from "next/navigation";
import { createServerSupabase, getOwnerUser } from "@/lib/auth";
import { TopNav } from "@/components/TopNav";

export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await getOwnerUser();
  if (!user) redirect("/login");

  let siteTitle = "Daily Briefing";
  try {
    const supabase = await createServerSupabase();
    const { data } = await supabase
      .from("digest_settings")
      .select("site_title")
      .eq("id", 1)
      .single();
    if (data?.site_title) siteTitle = data.site_title;
  } catch {
    // Table may not be initialized yet
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#FAF9F6]">
      <TopNav siteTitle={siteTitle} />
      <main className="flex-1 mx-auto w-full max-w-4xl px-4 sm:px-6 py-8 sm:py-10">
        {children}
      </main>
    </div>
  );
}
