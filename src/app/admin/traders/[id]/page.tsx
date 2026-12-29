import { notFound } from "next/navigation";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { requireAdminSessionContext } from "@/lib/auth/admin";
import { createAdminClient } from "@/lib/supabase/admin";
import { fetchUserTrades } from "@/lib/trades/server-queries";
import { SetupRequired } from "@/components/setup-required";
import { AppShell } from "@/components/app-shell";
import { AdminTraderDetailClient } from "@/components/admin/admin-trader-detail-client";
import type {
  Account,
  DailyFeedback,
  DisciplineFlag,
  Profile,
} from "@/lib/types/database";

export default async function AdminTraderDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  if (!isSupabaseConfigured()) {
    return <SetupRequired />;
  }

  const [{ id }, { profile }] = await Promise.all([
    params,
    requireAdminSessionContext(),
  ]);

  const admin = createAdminClient();
  const [targetRes, accountsRes, trades, fbRes, flagsRes] = await Promise.all([
    admin.from("profiles").select("*").eq("id", id).maybeSingle(),
    admin
      .from("accounts")
      .select("*")
      .eq("user_id", id)
      .order("created_at", { ascending: false }),
    fetchUserTrades(admin, id, 500),
    admin
      .from("daily_feedback")
      .select("*")
      .eq("user_id", id)
      .order("feedback_date", { ascending: false }),
    admin
      .from("discipline_flags")
      .select("*")
      .eq("user_id", id)
      .order("flag_date", { ascending: false }),
  ]);

  if (!targetRes.data) {
    notFound();
  }

  return (
    <AppShell profile={profile}>
      <AdminTraderDetailClient
        targetProfile={targetRes.data as Profile}
        initialAccounts={(accountsRes.data ?? []) as Account[]}
        initialTrades={trades}
        initialFeedback={(fbRes.data ?? []) as DailyFeedback[]}
        initialFlags={(flagsRes.data ?? []) as DisciplineFlag[]}
      />
    </AppShell>
  );
}
