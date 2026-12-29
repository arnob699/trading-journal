import { isSupabaseConfigured } from "@/lib/supabase/env";
import { requireSessionContext } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import {
  getDefaultPeriodKey,
  type LeaderboardEntry,
} from "@/lib/leaderboard/periods";
import { SetupRequired } from "@/components/setup-required";
import { AppShell } from "@/components/app-shell";
import { LeaderboardClient } from "@/components/leaderboard/leaderboard-client";

export default async function LeaderboardPage() {
  if (!isSupabaseConfigured()) {
    return <SetupRequired />;
  }

  const { profile, user } = await requireSessionContext();
  const supabase = await createClient();
  const periodType = "monthly" as const;
  const periodKey = getDefaultPeriodKey(periodType);

  const { data } = await supabase.rpc("get_leaderboard_period", {
    p_period_type: periodType,
    p_period_key: periodKey,
  });

  return (
    <AppShell profile={profile}>
      <LeaderboardClient
        initialRows={(data ?? []) as LeaderboardEntry[]}
        initialPeriodType={periodType}
        initialPeriodKey={periodKey}
        currentUserId={user.id}
      />
    </AppShell>
  );
}
