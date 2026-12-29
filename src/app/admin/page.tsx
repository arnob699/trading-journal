import { isSupabaseConfigured } from "@/lib/supabase/env";
import { requireAdminSessionContext } from "@/lib/auth/admin";
import { createAdminClient } from "@/lib/supabase/admin";
import { SetupRequired } from "@/components/setup-required";
import { AppShell } from "@/components/app-shell";
import { AdminOverviewClient } from "@/components/admin/admin-overview-client";

export default async function AdminPage() {
  if (!isSupabaseConfigured()) {
    return <SetupRequired />;
  }

  const { profile } = await requireAdminSessionContext();
  const admin = createAdminClient();

  const [{ data: profiles }, { data: accounts }, { data: trades }, { data: flags }] =
    await Promise.all([
      admin.from("profiles").select("*").order("created_at", { ascending: false }),
      admin.from("accounts").select("id, user_id, is_breached"),
      admin.from("trades").select("id, user_id"),
      admin.from("discipline_flags").select("id, user_id"),
    ]);

  const accCount = new Map<string, number>();
  const breachCount = new Map<string, number>();
  for (const a of accounts ?? []) {
    accCount.set(a.user_id, (accCount.get(a.user_id) ?? 0) + 1);
    if (a.is_breached) {
      breachCount.set(a.user_id, (breachCount.get(a.user_id) ?? 0) + 1);
    }
  }
  const tradeCount = new Map<string, number>();
  for (const t of trades ?? []) {
    tradeCount.set(t.user_id, (tradeCount.get(t.user_id) ?? 0) + 1);
  }
  const flagCount = new Map<string, number>();
  for (const f of flags ?? []) {
    flagCount.set(f.user_id, (flagCount.get(f.user_id) ?? 0) + 1);
  }

  const rows = (profiles ?? []).map((p) => ({
    ...p,
    account_count: accCount.get(p.id) ?? 0,
    breached_count: breachCount.get(p.id) ?? 0,
    trade_count: tradeCount.get(p.id) ?? 0,
    flag_count: flagCount.get(p.id) ?? 0,
  }));

  return (
    <AppShell profile={profile}>
      <AdminOverviewClient
        initialTraders={rows}
        currentAdminId={profile.id}
      />
    </AppShell>
  );
}
