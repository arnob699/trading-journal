import { isSupabaseConfigured } from "@/lib/supabase/env";
import { requireSessionContext } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { toDhakaDateString } from "@/lib/time/dhaka";
import { computeEffectiveLoginStreak } from "@/lib/streaks/badges";
import { SetupRequired } from "@/components/setup-required";
import { AppShell } from "@/components/app-shell";
import { RewardsClient } from "@/components/rewards/rewards-client";
import type { LoginStreakState, UserBadge } from "@/lib/types/database";

export default async function RewardsPage() {
  if (!isSupabaseConfigured()) {
    return <SetupRequired />;
  }

  const { profile, user } = await requireSessionContext();
  const supabase = await createClient();
  const todayDhaka = toDhakaDateString();

  const [streakRes, claimsRes, badgesRes] = await Promise.all([
    supabase
      .from("login_streaks")
      .select("*")
      .eq("user_id", user.id)
      .maybeSingle(),
    supabase
      .from("login_streak_claims")
      .select("id, claim_date, claimed_at")
      .eq("user_id", user.id)
      .order("claim_date", { ascending: false })
      .limit(30),
    supabase
      .from("user_badges")
      .select("*")
      .eq("user_id", user.id)
      .order("threshold_days", { ascending: true }),
  ]);

  const raw = streakRes.data as LoginStreakState | null;
  const effective = computeEffectiveLoginStreak({
    storedCurrentStreak: raw?.current_streak ?? 0,
    storedLongestStreak: raw?.longest_streak ?? 0,
    lastClaimedDate: raw?.last_claimed_date ?? null,
    todayDhaka,
  });

  return (
    <AppShell profile={profile}>
      <RewardsClient
        profile={profile}
        todayDhaka={todayDhaka}
        initialClaimedToday={effective.claimedToday}
        initialLoginCurrent={effective.effectiveCurrentStreak}
        initialLoginLongest={effective.longestStreak}
        initialLastClaimedDate={raw?.last_claimed_date ?? null}
        initialFeedbackCurrent={raw?.current_feedback_streak ?? 0}
        initialFeedbackLongest={raw?.longest_feedback_streak ?? 0}
        initialBadges={(badgesRes.data ?? []) as UserBadge[]}
        initialClaims={
          (claimsRes.data ?? []) as Array<{
            id: string;
            claim_date: string;
            claimed_at: string;
          }>
        }
      />
    </AppShell>
  );
}
