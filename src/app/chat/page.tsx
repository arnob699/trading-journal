import { isSupabaseConfigured } from "@/lib/supabase/env";
import { requireSessionContext } from "@/lib/auth/session";
import { SetupRequired } from "@/components/setup-required";
import { AppShell } from "@/components/app-shell";
import { PublicChatClient } from "@/components/chat/public-chat-client";

export default async function PublicChatPage() {
  if (!isSupabaseConfigured()) {
    return <SetupRequired />;
  }

  const { profile } = await requireSessionContext();

  return (
    <AppShell profile={profile}>
      <PublicChatClient profile={profile} />
    </AppShell>
  );
}
