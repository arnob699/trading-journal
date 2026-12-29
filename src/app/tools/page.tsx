import { isSupabaseConfigured } from "@/lib/supabase/env";
import { requireSessionContext } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { fetchUserTrades } from "@/lib/trades/server-queries";
import { SetupRequired } from "@/components/setup-required";
import { AppShell } from "@/components/app-shell";
import { ToolsClient } from "@/components/tools/tools-client";
import type {
  AccountWithEstimates,
  DailyFeedback,
  DisciplineFlag,
} from "@/lib/types/database";

export default async function ToolsPage() {
  if (!isSupabaseConfigured()) {
    return <SetupRequired />;
  }

  const { profile, user } = await requireSessionContext();
  const supabase = await createClient();

  const [accountsRes, configsRes, trades, fbRes, flagRes] = await Promise.all([
    supabase.rpc("get_accounts_with_estimates"),
    supabase
      .from("asset_configs")
      .select("*")
      .eq("user_id", user.id)
      .order("symbol", { ascending: true }),
    fetchUserTrades(supabase, user.id, 300),
    supabase
      .from("daily_feedback")
      .select("*")
      .eq("user_id", user.id)
      .order("feedback_date", { ascending: false })
      .limit(90),
    supabase
      .from("discipline_flags")
      .select("*")
      .eq("user_id", user.id)
      .order("flag_date", { ascending: false })
      .limit(90),
  ]);

  return (
    <AppShell profile={profile}>
      <ToolsClient
        profile={profile}
        accounts={(accountsRes.data ?? []) as AccountWithEstimates[]}
        initialAssetConfigs={configsRes.data ?? []}
        trades={trades}
        feedbackList={(fbRes.data ?? []) as DailyFeedback[]}
        flags={(flagRes.data ?? []) as DisciplineFlag[]}
      />
    </AppShell>
  );
}
