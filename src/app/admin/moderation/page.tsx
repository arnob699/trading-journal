import { isSupabaseConfigured } from "@/lib/supabase/env";
import { requireAdminSessionContext } from "@/lib/auth/admin";
import { SetupRequired } from "@/components/setup-required";
import { AppShell } from "@/components/app-shell";
import { AdminModerationClient } from "@/components/admin/admin-moderation-client";

export default async function AdminModerationPage() {
  if (!isSupabaseConfigured()) {
    return <SetupRequired />;
  }

  const { profile } = await requireAdminSessionContext();

  return (
    <AppShell profile={profile}>
      <AdminModerationClient />
    </AppShell>
  );
}
