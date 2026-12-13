import { createServerSupabase } from "@/lib/auth";
import { DigestReader } from "@/components/DigestReader";
import type { DigestEdition, DigestItem, DigestTopic } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function DigestPage() {
  const supabase = await createServerSupabase();

  const [edRes, topicsRes, bookmarksRes] = await Promise.all([
    supabase
      .from("digest_editions")
      .select("*")
      .order("edition_date", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(20),
    supabase.from("digest_topics").select("*").order("sort_order", { ascending: true }),
    supabase
      .from("digest_items")
      .select("*")
      .eq("bookmarked", true)
      .order("created_at", { ascending: false })
      .limit(60),
  ]);

  if (edRes.error?.code === "42P01" || topicsRes.error?.code === "42P01") {
    return (
      <DigestReader
        editions={[]}
        initialItems={[]}
        bookmarkedItems={[]}
        topics={[]}
        schemaMissing
      />
    );
  }

  const editions = (edRes.data as DigestEdition[]) || [];
  const topics = (topicsRes.data as DigestTopic[]) || [];
  const bookmarks = (bookmarksRes.data as DigestItem[]) || [];

  let initialItems: DigestItem[] = [];
  if (editions[0]) {
    const { data } = await supabase
      .from("digest_items")
      .select("*")
      .eq("edition_id", editions[0].id)
      .order("relevance_score", { ascending: false });
    initialItems = (data as DigestItem[]) || [];
  }

  return (
    <DigestReader
      editions={editions}
      initialItems={initialItems}
      bookmarkedItems={bookmarks}
      topics={topics}
    />
  );
}
