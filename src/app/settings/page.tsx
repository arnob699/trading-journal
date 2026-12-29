import { isSupabaseConfigured } from "@/lib/supabase/env";
import { requireSessionContext } from "@/lib/auth/session";
import { SetupRequired } from "@/components/setup-required";
import { AppShell } from "@/components/app-shell";
import { SettingsClient } from "@/components/settings-client";

export default async function SettingsPage() {
  if (!isSupabaseConfigured()) {
    return <SetupRequired />;
  }

  const { profile } = await requireSessionContext();

  return (
    <AppShell profile={profile}>
      <SettingsClient profile={profile} />
    </AppShell>
  );
}
