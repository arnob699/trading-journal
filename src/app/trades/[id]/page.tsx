import { notFound } from "next/navigation";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { requireSessionContext } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import {
  fetchSingleTrade,
  fetchUserStrategies,
} from "@/lib/trades/server-queries";
import { SetupRequired } from "@/components/setup-required";
import { AppShell } from "@/components/app-shell";
import { TradeDetailClient } from "@/components/trades/trade-detail-client";
import type { AccountWithEstimates } from "@/lib/types/database";

export default async function TradeDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  if (!isSupabaseConfigured()) {
    return <SetupRequired />;
  }

  const { id } = await params;
  const { profile, user } = await requireSessionContext();
  const supabase = await createClient();

  const [trade, accountsRes, strategies] = await Promise.all([
    fetchSingleTrade(supabase, user.id, id),
    supabase.rpc("get_accounts_with_estimates"),
    fetchUserStrategies(supabase, user.id),
  ]);

  if (!trade) {
    notFound();
  }

  return (
    <AppShell profile={profile}>
      <TradeDetailClient
        initialTrade={trade}
        accounts={(accountsRes.data ?? []) as AccountWithEstimates[]}
        strategies={strategies}
        serverNowIso={new Date().toISOString()}
      />
    </AppShell>
  );
}
