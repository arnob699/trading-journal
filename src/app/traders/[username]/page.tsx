import { notFound } from "next/navigation";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { requireSessionContext } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { sanitizePublicTraderOverview } from "@/lib/privacy/public-trader";
import { SetupRequired } from "@/components/setup-required";
import { AppShell } from "@/components/app-shell";
import { PublicTraderClient } from "@/components/traders/public-trader-client";

export default async function PublicTraderPage({
  params,
}: {
  params: Promise<{ username: string }>;
}) {
  if (!isSupabaseConfigured()) {
    return <SetupRequired />;
  }

  const [{ username }, { profile }] = await Promise.all([
    params,
    requireSessionContext(),
  ]);

  const supabase = await createClient();
  const { data } = await supabase.rpc("get_public_trader_overview", {
    p_username: username,
  });

  if (!data) {
    notFound();
  }

  const admin = createAdminClient();
  const overview = await sanitizePublicTraderOverview(
    data as Record<string, unknown>,
    async (storagePath) => {
      const { data: signed } = await admin.storage
        .from("trade-charts")
        .createSignedUrl(storagePath, 120);
      return signed?.signedUrl ?? null;
    }
  );

  return (
    <AppShell profile={profile}>
      <PublicTraderClient overview={overview} currentUserId={profile.id} />
    </AppShell>
  );
}
