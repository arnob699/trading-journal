import { isSupabaseConfigured } from "@/lib/supabase/env";
import { requireSessionContext } from "@/lib/auth/session";
import { SetupRequired } from "@/components/setup-required";
import { AppShell } from "@/components/app-shell";
import { FriendsChatClient } from "@/components/friends/friends-chat-client";

export default async function FriendsPage({
  searchParams,
}: {
  searchParams: Promise<{ user?: string; friendId?: string }>;
}) {
  if (!isSupabaseConfigured()) {
    return <SetupRequired />;
  }

  const [{ profile }, params] = await Promise.all([
    requireSessionContext(),
    searchParams,
  ]);

  return (
    <AppShell profile={profile}>
      <FriendsChatClient
        profile={profile}
        initialUsernameQuery={params.user ?? ""}
        initialFriendId={params.friendId ?? null}
      />
    </AppShell>
  );
}
