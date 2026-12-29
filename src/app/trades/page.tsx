import { isSupabaseConfigured } from "@/lib/supabase/env";
import { requireSessionContext } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { fetchUserTrades } from "@/lib/trades/server-queries";
import { SetupRequired } from "@/components/setup-required";
import { AppShell } from "@/components/app-shell";
import { TradesManager } from "@/components/trades/trades-manager";

export default async function TradesPage() {
  if (!isSupabaseConfigured()) {
    return <SetupRequired />;
  }

  const { profile, user } = await requireSessionContext();
  const supabase = await createClient();
  const trades = await fetchUserTrades(supabase, user.id);

  return (
    <AppShell profile={profile}>
      <TradesManager initialTrades={trades} />
    </AppShell>
  );
}
