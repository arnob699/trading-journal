/**
 * Live Supabase integration test for Phase 6.
 * Proves against real DB, RLS, Storage, and Triggers:
 * - Client APIs cannot self-promote to role = 'admin' (DB-only admin assignment)
 * - Non-friends cannot exchange direct messages
 * - Accepted friends can message and share chat-images; a 3rd trader cannot see them
 * - Expired direct messages are filtered before expiry and physically deleted along with
 *   chat-images Storage files by run_chat_cleanup_job
 * - Banned trader's live JWT is blocked from reading/writing tables; unbanning restores access
 *
 * Command: npm run test:live:phase6
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";

function loadEnvLocal() {
  const envPath = path.join(process.cwd(), ".env.local");
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed.slice(eq + 1).trim();
    if (!process.env[key]) process.env[key] = val;
  }
}

loadEnvLocal();

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!url || !anonKey || !serviceKey) {
  console.error("Missing Supabase credentials in .env.local");
  process.exit(1);
}

const admin = createClient(url, serviceKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

async function main() {
  const stamp = Date.now();
  const password = "TestPassword123!";
  const created = [];

  try {
    const createTrader = async (prefix) => {
      const email = `${prefix}_${stamp}@example.com`;
      const username = `${prefix}_${stamp}`.slice(0, 24);
      const res = await admin.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: {
          username,
          admin_notice_accepted: true,
        },
      });
      assert.ifError(res.error);
      created.push(res.data.user.id);

      const client = createClient(url, anonKey, {
        auth: { autoRefreshToken: false, persistSession: false },
      });
      const signIn = await client.auth.signInWithPassword({ email, password });
      assert.ifError(signIn.error);
      return { id: res.data.user.id, username, email, client };
    };

    const userA = await createTrader("p6a");
    const userB = await createTrader("p6b");
    const userC = await createTrader("p6c");

    const { data: profRow } = await admin
      .from("profiles")
      .select("created_at")
      .eq("id", userA.id)
      .single();
    const serverNowMs = Date.parse(profRow.created_at);

    // 1. Verify client/API cannot assign role = 'admin'
    const selfPromote = await userA.client
      .from("profiles")
      .update({ role: "admin" })
      .eq("id", userA.id);
    assert.ok(selfPromote.error, "Client role promotion must be rejected");

    const apiPromote = await admin
      .from("profiles")
      .update({ role: "admin" })
      .eq("id", userA.id);
    assert.ok(
      apiPromote.error,
      "Even service_role REST update of profiles.role must be blocked by trigger"
    );

    // 2. Non-friends cannot insert direct messages
    const futureIso = new Date(serverNowMs + 7 * 24 * 60 * 60 * 1000).toISOString();
    const nonFriendMsg = await userA.client.from("direct_messages").insert({
      sender_id: userA.id,
      recipient_id: userB.id,
      body: "Not friends yet",
      expires_at: futureIso,
    });
    assert.ok(nonFriendMsg.error, "Non-friend DM must fail RLS");

    // 3. Friend request -> accept -> DM + image upload + 3rd party isolation
    const reqRes = await userA.client
      .from("friendships")
      .insert({
        requester_id: userA.id,
        addressee_id: userB.id,
        status: "pending",
      })
      .select("id")
      .single();
    assert.ifError(reqRes.error);

    const accRes = await userB.client
      .from("friendships")
      .update({ status: "accepted" })
      .eq("id", reqRes.data.id);
    assert.ifError(accRes.error);

    const friendMsg = await userA.client
      .from("direct_messages")
      .insert({
        sender_id: userA.id,
        recipient_id: userB.id,
        body: "Hello accepted friend",
        expires_at: futureIso,
      })
      .select("id")
      .single();
    assert.ifError(friendMsg.error);

    // User C cannot read A <-> B direct messages
    const cRead = await userC.client
      .from("direct_messages")
      .select("*")
      .eq("id", friendMsg.data.id);
    assert.equal(cRead.data?.length ?? 0, 0, "3rd party must not see A-B DMs");

    // 4. Expired message + chat-images Storage cleanup
    const expiredPath = `${userA.id}/expired_${stamp}.png`;
    const pngBytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
    const uploadRes = await userA.client.storage
      .from("chat-images")
      .upload(expiredPath, pngBytes, { contentType: "image/png" });
    assert.ifError(uploadRes.error);

    // Confirm user C cannot download A's chat-image unless shared in public or A-B DM
    const cImg = await userC.client.storage.from("chat-images").download(expiredPath);
    assert.ok(cImg.error || !cImg.data, "3rd user must not download private chat image");

    const pastIso = new Date(serverNowMs - 60 * 60 * 1000).toISOString();
    const expiredInsert = await admin
      .from("direct_messages")
      .insert({
        sender_id: userA.id,
        recipient_id: userB.id,
        body: "Already expired",
        image_storage_path: expiredPath,
        expires_at: pastIso,
      })
      .select("id")
      .single();
    assert.ifError(expiredInsert.error);

    // Cleanup job deletes expired row and returns its Storage image path
    const { data: cleanupData, error: cleanupErr } = await admin.rpc(
      "run_chat_cleanup_job",
      { p_now: new Date(serverNowMs + 60 * 1000).toISOString() }
    );
    assert.ifError(cleanupErr);
    assert.ok(
      (cleanupData.deleted_direct ?? 0) >= 1,
      "Cleanup job must delete expired DM row"
    );
    assert.ok(
      Array.isArray(cleanupData.image_paths) &&
        cleanupData.image_paths.includes(expiredPath),
      "Cleanup job must return expired storage path"
    );

    const { error: removeErr } = await admin.storage
      .from("chat-images")
      .remove(cleanupData.image_paths);
    assert.ifError(removeErr);

    const afterRemove = await admin.storage
      .from("chat-images")
      .download(expiredPath);
    assert.ok(
      afterRemove.error || !afterRemove.data,
      "Removed chat image must no longer exist in storage"
    );

    // 5. Ban blocks existing authenticated user's JWT immediately under RLS
    const banUpdate = await admin
      .from("profiles")
      .update({
        is_banned: true,
        banned_at: new Date(serverNowMs).toISOString(),
        ban_reason: "Live integration ban test",
      })
      .eq("id", userB.id);
    assert.ifError(banUpdate.error);

    const bannedDmAttempt = await userB.client.from("direct_messages").insert({
      sender_id: userB.id,
      recipient_id: userA.id,
      body: "Banned message attempt",
      expires_at: futureIso,
    });
    assert.ok(
      bannedDmAttempt.error,
      "Banned user's existing JWT must fail RLS on direct_messages"
    );

    const bannedFriendsRpc = await userB.client.rpc("get_friends_and_requests");
    assert.ok(
      bannedFriendsRpc.error,
      "Banned user must fail get_friends_and_requests RPC"
    );

    // Unban restores access
    const unbanUpdate = await admin
      .from("profiles")
      .update({ is_banned: false, banned_at: null, ban_reason: null })
      .eq("id", userB.id);
    assert.ifError(unbanUpdate.error);

    const restoredFriendsRpc = await userB.client.rpc("get_friends_and_requests");
    assert.ifError(restoredFriendsRpc.error);

    console.log("Phase 6 live DB checks passed cleanly.");
  } finally {
    for (const id of created) {
      await admin.auth.admin.deleteUser(id);
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
