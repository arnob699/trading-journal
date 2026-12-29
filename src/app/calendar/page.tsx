import { isSupabaseConfigured } from "@/lib/supabase/env";
import { requireSessionContext } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { fetchUserTrades } from "@/lib/trades/server-queries";
import { SetupRequired } from "@/components/setup-required";
import { AppShell } from "@/components/app-shell";
import { CalendarClient } from "@/components/calendar/calendar-client";
import type { DailyFeedback, DisciplineFlag } from "@/lib/types/database";

export default async function CalendarPage({
  searchParams,
}: {
  searchParams: Promise<{ date?: string }>;
}) {
  if (!isSupabaseConfigured()) {
    return <SetupRequired />;
  }

  const [{ date }, { profile, user }] = await Promise.all([
    searchParams,
    requireSessionContext(),
  ]);
  const supabase = await createClient();

  const [trades, fbRes, flagRes] = await Promise.all([
    fetchUserTrades(supabase, user.id, 400),
    supabase
      .from("daily_feedback")
      .select("*")
      .eq("user_id", user.id)
      .order("feedback_date", { ascending: false })
      .limit(200),
    supabase
      .from("discipline_flags")
      .select("*")
      .eq("user_id", user.id)
      .order("flag_date", { ascending: false })
      .limit(200),
  ]);

  return (
    <AppShell profile={profile}>
      <CalendarClient
        trades={trades}
        feedbackList={(fbRes.data ?? []) as DailyFeedback[]}
        flags={(flagRes.data ?? []) as DisciplineFlag[]}
        initialDate={date}
      />
    </AppShell>
  );
}
