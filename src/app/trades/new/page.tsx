import { isSupabaseConfigured } from "@/lib/supabase/env";
import { requireSessionContext } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { fetchUserStrategies } from "@/lib/trades/server-queries";
import { SetupRequired } from "@/components/setup-required";
import { AppShell } from "@/components/app-shell";
import { AddTradeClient } from "@/components/trades/add-trade-client";
import type { AccountWithEstimates, TradeDraft } from "@/lib/types/database";

export default async function AddTradePage() {
  if (!isSupabaseConfigured()) {
    return <SetupRequired />;
  }

  const { profile, user } = await requireSessionContext();
  const supabase = await createClient();

  const [accountsRes, strategies, draftRes, recentAssetsRes] = await Promise.all([
    supabase.rpc("get_accounts_with_estimates"),
    fetchUserStrategies(supabase, user.id),
    supabase
      .from("trade_drafts")
      .select("*")
      .eq("user_id", user.id)
      .is("trade_id", null)
      .maybeSingle(),
    supabase
      .from("trades")
      .select("asset")
      .eq("user_id", user.id)
      .order("opened_at", { ascending: false })
      .limit(12),
  ]);

  const accounts = (accountsRes.data ?? []) as AccountWithEstimates[];
  const recentAssets = Array.from(
    new Set((recentAssetsRes.data ?? []).map((r) => r.asset as string))
  );

  return (
    <AppShell profile={profile}>
      <AddTradeClient
        profile={profile}
        accounts={accounts}
        strategies={strategies}
        initialDraft={(draftRes.data as TradeDraft | null) ?? null}
        recentAssets={recentAssets}
      />
    </AppShell>
  );
}
