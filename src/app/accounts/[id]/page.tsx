import { notFound } from "next/navigation";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { requireSessionContext } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { SetupRequired } from "@/components/setup-required";
import { AppShell } from "@/components/app-shell";
import { AccountDetailClient } from "@/components/accounts/account-detail-client";
import type { AccountWithEstimates } from "@/lib/types/database";

export default async function AccountDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  if (!isSupabaseConfigured()) {
    return <SetupRequired />;
  }

  const { id } = await params;
  const { profile } = await requireSessionContext();
  const supabase = await createClient();
  const { data } = await supabase.rpc("get_accounts_with_estimates");
  const account = ((data ?? []) as AccountWithEstimates[]).find(
    (item) => item.id === id
  );

  if (!account) {
    notFound();
  }

  return (
    <AppShell profile={profile}>
      <AccountDetailClient initialAccount={account} />
    </AppShell>
  );
}
