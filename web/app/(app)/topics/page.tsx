import { createServerSupabase } from "@/lib/auth";
import { TopicsManager } from "@/components/TopicsManager";
import type { DigestSource, DigestTopic } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function TopicsPage() {
  const supabase = await createServerSupabase();

  const [topicsRes, sourcesRes] = await Promise.all([
    supabase.from("digest_topics").select("*").order("sort_order", { ascending: true }),
    supabase.from("digest_sources").select("*").order("created_at", { ascending: false }),
  ]);

  return (
    <TopicsManager
      initialTopics={(topicsRes.data as DigestTopic[]) || []}
      initialSources={(sourcesRes.data as DigestSource[]) || []}
    />
  );
}
