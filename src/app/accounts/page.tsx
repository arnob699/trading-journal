import { Suspense } from "react";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { requireSessionContext } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { SetupRequired } from "@/components/setup-required";
import { AppShell } from "@/components/app-shell";
import { AccountsManager } from "@/components/accounts/accounts-manager";
import type { AccountWithEstimates } from "@/lib/types/database";

export default async function AccountsPage() {
  if (!isSupabaseConfigured()) {
    return <SetupRequired />;
  }

  const { profile, user } = await requireSessionContext();
  const supabase = await createClient();
  const { data } = await supabase.rpc("get_accounts_with_estimates");
  const accounts = (data ?? []) as AccountWithEstimates[];

  return (
    <AppShell profile={profile}>
      <Suspense fallback={<div className="text-xs text-[var(--muted)]">Loading accounts...</div>}>
        <AccountsManager initialAccounts={accounts} userId={user.id} />
      </Suspense>
    </AppShell>
  );
}
