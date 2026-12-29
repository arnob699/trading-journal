import { isSupabaseConfigured } from "@/lib/supabase/env";
import { requireSessionContext } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import {
  fetchUserStrategies,
  fetchUserTrades,
} from "@/lib/trades/server-queries";
import { SetupRequired } from "@/components/setup-required";
import { AppShell } from "@/components/app-shell";
import { AnalyticsClient } from "@/components/analytics/analytics-client";
import type {
  AccountWithEstimates,
  DisciplineFlag,
  LoginStreakState,
} from "@/lib/types/database";

export default async function AnalyticsPage({
  searchParams,
}: {
  searchParams: Promise<{ account?: string }>;
}) {
  if (!isSupabaseConfigured()) {
    return <SetupRequired />;
  }

  const [{ account }, { profile, user }] = await Promise.all([
    searchParams,
    requireSessionContext(),
  ]);
  const supabase = await createClient();

  const [trades, accountsRes, strategies, flagRes, streakRes] = await Promise.all([
    fetchUserTrades(supabase, user.id, 1000),
    supabase.rpc("get_accounts_with_estimates"),
    fetchUserStrategies(supabase, user.id),
    supabase
      .from("discipline_flags")
      .select("*")
      .eq("user_id", user.id)
      .order("flag_date", { ascending: false }),
    supabase
      .from("login_streaks")
      .select("*")
      .eq("user_id", user.id)
      .maybeSingle(),
  ]);

  return (
    <AppShell profile={profile}>
      <AnalyticsClient
        trades={trades}
        accounts={(accountsRes.data ?? []) as AccountWithEstimates[]}
        strategies={strategies}
        flags={(flagRes.data ?? []) as DisciplineFlag[]}
        streak={(streakRes.data as LoginStreakState | null) ?? null}
        initialAccountId={account}
      />
    </AppShell>
  );
}
