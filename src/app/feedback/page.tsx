import { isSupabaseConfigured } from "@/lib/supabase/env";
import { requireSessionContext } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { getActiveFeedbackWindow } from "@/lib/feedback/window";
import { SetupRequired } from "@/components/setup-required";
import { AppShell } from "@/components/app-shell";
import { FeedbackClient } from "@/components/feedback/feedback-client";
import type {
  DailyFeedback,
  DisciplineFlag,
  LoginStreakState,
} from "@/lib/types/database";

export default async function FeedbackPage() {
  if (!isSupabaseConfigured()) {
    return <SetupRequired />;
  }

  const { profile, user } = await requireSessionContext();
  const supabase = await createClient();
  const win = getActiveFeedbackWindow(new Date());

  const [fbRes, flagRes, streakRes, tradesTodayRes] = await Promise.all([
    supabase
      .from("daily_feedback")
      .select("*")
      .eq("user_id", user.id)
      .order("feedback_date", { ascending: false })
      .limit(60),
    supabase
      .from("discipline_flags")
      .select("*")
      .eq("user_id", user.id)
      .order("flag_date", { ascending: false })
      .limit(60),
    supabase
      .from("login_streaks")
      .select("*")
      .eq("user_id", user.id)
      .maybeSingle(),
    supabase
      .from("trades")
      .select("id", { count: "exact", head: true })
      .eq("user_id", user.id)
      .eq("opened_date_dhaka", win.activeDate),
  ]);

  return (
    <AppShell profile={profile}>
      <FeedbackClient
        profile={profile}
        initialFeedback={(fbRes.data ?? []) as DailyFeedback[]}
        initialFlags={(flagRes.data ?? []) as DisciplineFlag[]}
        initialStreak={(streakRes.data as LoginStreakState | null) ?? null}
        tradesOpenedOnActiveDate={tradesTodayRes.count ?? 0}
      />
    </AppShell>
  );
}
