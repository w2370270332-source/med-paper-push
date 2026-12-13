import { createServerSupabase } from "@/lib/auth";
import { DeliveryControl } from "@/components/DeliveryControl";
import type { DigestEdition, DigestSettings } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function DeliveryPage() {
  const supabase = await createServerSupabase();

  const [settingsRes, editionsRes] = await Promise.all([
    supabase.from("digest_settings").select("*").eq("id", 1).maybeSingle(),
    supabase
      .from("digest_editions")
      .select("id, edition_number, edition_date, title, item_count, email_status, email_error, sent_to, stats, created_at")
      .order("created_at", { ascending: false })
      .limit(10),
  ]);

  return (
    <DeliveryControl
      initialSettings={(settingsRes.data as DigestSettings) || null}
      recentEditions={(editionsRes.data as DigestEdition[]) || []}
    />
  );
}
