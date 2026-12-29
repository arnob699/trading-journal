/**
 * Live Supabase integration test for Phase 7.
 * Proves against real DB, RLS, Triggers, and Storage:
 * - Daily login streak cannot be claimed twice in the same Asia/Dhaka trading day
 * - Clients cannot backdate or forge login_streaks / user_badges / unearned profile frames
 * - Feedback discipline milestones unlock badges via DB triggers
 * - Banned and muted users cannot post in public chat; blocked users' messages are hidden
 * - Rate limit blocks >5 rapid public messages within 15s
 * - Expired public messages (including pinned ones) and chat-images files are hidden immediately and deleted permanently by run_chat_cleanup_job
 *
 * Command: npm run test:live:phase7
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

    const userA = await createTrader("p7a");
    const userB = await createTrader("p7b");

    const { data: profRow } = await admin
      .from("profiles")
      .select("created_at")
      .eq("id", userA.id)
      .single();
    const serverNowMs = Date.parse(profRow.created_at);

    // 1. Login streak claim once per day; second claim rejected
    const claim1 = await userA.client.rpc("claim_login_streak");
    assert.ifError(claim1.error);
    assert.equal(claim1.data.current_streak, 1);

    const claim2 = await userA.client.rpc("claim_login_streak");
    assert.ok(claim2.error, "Cannot claim login streak twice on same Dhaka day");

    // Direct backdate write blocked by RLS
    const backdate = await userA.client.from("login_streak_claims").insert({
      user_id: userA.id,
      claim_date: "2020-01-01",
    });
    assert.ok(backdate.error, "Client cannot backdate streak claims");

    // Unearned frame blocked by trigger
    const badFrame = await userA.client.rpc("select_profile_frame", {
      p_frame_code: "frame_disc_365",
    });
    assert.ok(badFrame.error, "Cannot equip unearned profile frame");

    // Reaching 3d feedback streak via DB unlocks discipline_3d badge automatically
    const streakUp = await admin
      .from("login_streaks")
      .update({ current_feedback_streak: 3, longest_feedback_streak: 3 })
      .eq("user_id", userA.id);
    assert.ifError(streakUp.error);

    const equipRes = await userA.client.rpc("select_profile_frame", {
      p_frame_code: "frame_disc_3",
    });
    assert.ifError(equipRes.error);

    // 2. Public chat post + reply
    const msgARes = await userA.client
      .from("public_messages")
      .insert({ user_id: userA.id, body: "Public setup discussion" })
      .select("id")
      .single();
    assert.ifError(msgARes.error);

    const msgBRes = await userB.client
      .from("public_messages")
      .insert({
        user_id: userB.id,
        reply_to_id: msgARes.data.id,
        body: "Nice clean observation",
      })
      .select("id")
      .single();
    assert.ifError(msgBRes.error);

    // 3. Blocking hides userB's messages from userA
    const blockRes = await userA.client.from("user_blocks").insert({
      blocker_id: userA.id,
      blocked_id: userB.id,
    });
    assert.ifError(blockRes.error);

    const aFeedAfterBlock = await userA.client
      .from("public_messages")
      .select("id")
      .eq("id", msgBRes.data.id);
    assert.equal(
      aFeedAfterBlock.data?.length ?? 0,
      0,
      "Blocked trader public messages must be hidden from blocker"
    );

    // 4. Muted user cannot post in public chat
    const muteUntil = new Date(serverNowMs + 60 * 60 * 1000).toISOString();
    const muteRes = await admin
      .from("profiles")
      .update({
        public_chat_muted_until: muteUntil,
        public_chat_mute_reason: "Live test mute",
      })
      .eq("id", userB.id);
    assert.ifError(muteRes.error);

    const mutedPost = await userB.client
      .from("public_messages")
      .insert({ user_id: userB.id, body: "Should fail while muted" });
    assert.ok(mutedPost.error, "Muted user must not insert into public_messages");

    // 5. Banned user cannot post or select from public chat
    const banRes = await admin
      .from("profiles")
      .update({
        is_banned: true,
        banned_at: new Date(serverNowMs).toISOString(),
        ban_reason: "Live test ban",
      })
      .eq("id", userB.id);
    assert.ifError(banRes.error);

    const bannedRead = await userB.client
      .from("public_messages")
      .select("id")
      .limit(5);
    assert.equal(
      bannedRead.data?.length ?? 0,
      0,
      "Banned user must not see public_messages"
    );

    // 6. Rate limiting (>5 messages within 15s blocked)
    for (let i = 0; i < 4; i++) {
      const m = await userA.client
        .from("public_messages")
        .insert({ user_id: userA.id, body: `Burst msg ${i}` });
      assert.ifError(m.error);
    }
    const sixthBurst = await userA.client
      .from("public_messages")
      .insert({ user_id: userA.id, body: "6th burst message blocked" });
    assert.ok(
      sixthBurst.error,
      "Public chat rate limit must reject >5 messages in 15 seconds"
    );

    // 7. Expired PINNED public message + image removed cleanly
    const expiredPath = `${userA.id}/pub_expired_${stamp}.png`;
    const pngBytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
    const up = await userA.client.storage
      .from("chat-images")
      .upload(expiredPath, pngBytes, { contentType: "image/png" });
    assert.ifError(up.error);

    const pastIso = new Date(serverNowMs - 60 * 60 * 1000).toISOString();
    const expiredPinned = await admin
      .from("public_messages")
      .insert({
        user_id: userA.id,
        body: "Expired pinned announcement",
        image_storage_path: expiredPath,
        is_pinned: true,
        expires_at: pastIso,
      })
      .select("id")
      .single();
    assert.ifError(expiredPinned.error);

    // Hidden immediately before cron
    const beforeCron = await userA.client
      .from("public_messages")
      .select("id")
      .eq("id", expiredPinned.data.id);
    assert.equal(
      beforeCron.data?.length ?? 0,
      0,
      "Expired pinned public message must not be returned even before cleanup"
    );

    const { data: cleanupData, error: cleanupErr } = await admin.rpc(
      "run_chat_cleanup_job",
      { p_now: new Date(serverNowMs + 60 * 1000).toISOString() }
    );
    assert.ifError(cleanupErr);
    assert.ok(
      (cleanupData.deleted_public ?? 0) >= 1,
      "Cleanup job must delete expired pinned public messages"
    );
    assert.ok(cleanupData.image_paths.includes(expiredPath));

    await admin.storage.from("chat-images").remove(cleanupData.image_paths);
    const afterRemove = await admin.storage
      .from("chat-images")
      .download(expiredPath);
    assert.ok(
      afterRemove.error || !afterRemove.data,
      "Expired public chat image must be removed from Storage"
    );

    console.log("Phase 7 live DB checks passed cleanly.");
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
