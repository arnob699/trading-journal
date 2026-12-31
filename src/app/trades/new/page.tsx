import { isSupabaseConfigured } from "@/lib/supabase/env";
import { requireSessionContext } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { fetchUserStrategies } from "@/lib/trades/server-queries";
import { toDhakaDateString } from "@/lib/time/dhaka";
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
  const todayDhaka = toDhakaDateString();

  const [accountsRes, strategies, draftRes, recentAssetsRes, todaysTradesRes] =
    await Promise.all([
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
      supabase
        .from("trades")
        .select("status, net_r, opened_date_dhaka, closed_date_dhaka")
        .eq("user_id", user.id)
        .or(`opened_date_dhaka.eq.${todayDhaka},closed_date_dhaka.eq.${todayDhaka}`),
    ]);

  const accounts = (accountsRes.data ?? []) as AccountWithEstimates[];
  const recentAssets = Array.from(
    new Set((recentAssetsRes.data ?? []).map((r) => r.asset as string))
  );
  const todaysRows = todaysTradesRes.data ?? [];
  const todaysOpenedCount = todaysRows.filter(
    (r) => r.opened_date_dhaka === todayDhaka
  ).length;
  const todaysClosedR = todaysRows
    .filter((r) => r.status === "closed" && r.closed_date_dhaka === todayDhaka)
    .reduce((sum, r) => sum + Number(r.net_r ?? 0), 0);

  return (
    <AppShell profile={profile}>
      <AddTradeClient
        profile={profile}
        accounts={accounts}
        strategies={strategies}
        initialDraft={(draftRes.data as TradeDraft | null) ?? null}
        recentAssets={recentAssets}
        todaysOpenedCount={todaysOpenedCount}
        todaysClosedR={todaysClosedR}
        serverNowIso={new Date().toISOString()}
      />
    </AppShell>
  );
}
