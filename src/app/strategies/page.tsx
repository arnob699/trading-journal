import { isSupabaseConfigured } from "@/lib/supabase/env";
import { requireSessionContext } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { fetchUserStrategies } from "@/lib/trades/server-queries";
import { SetupRequired } from "@/components/setup-required";
import { AppShell } from "@/components/app-shell";
import { StrategiesManager } from "@/components/strategies/strategies-manager";

export default async function StrategiesPage() {
  if (!isSupabaseConfigured()) {
    return <SetupRequired />;
  }

  const { profile, user } = await requireSessionContext();
  const supabase = await createClient();
  const strategies = await fetchUserStrategies(supabase, user.id);

  return (
    <AppShell profile={profile}>
      <StrategiesManager initialStrategies={strategies} />
    </AppShell>
  );
}
