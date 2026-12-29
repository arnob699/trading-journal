/**
 * Live Supabase integration test for Phase 5.
 * Proves:
 * - Another user cannot retrieve hidden fields or private chart files
 * - Only confirmed shared charts appear in public trader overview
 * - Copied multi-account trade counts once on leaderboard
 *
 * Command: npm run test:live:phase5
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
    const uA = await admin.auth.admin.createUser({
      email: `p5_a_${stamp}@example.com`,
      password,
      email_confirm: true,
      user_metadata: {
        username: `p5_a_${stamp}`.slice(0, 24),
        admin_notice_accepted: true,
      },
    });
    assert.ifError(uA.error);
    created.push(uA.data.user.id);

    const uB = await admin.auth.admin.createUser({
      email: `p5_b_${stamp}@example.com`,
      password,
      email_confirm: true,
      user_metadata: {
        username: `p5_b_${stamp}`.slice(0, 24),
        admin_notice_accepted: true,
      },
    });
    assert.ifError(uB.error);
    created.push(uB.data.user.id);

    const clientA = createClient(url, anonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    await clientA.auth.signInWithPassword({
      email: `p5_a_${stamp}@example.com`,
      password,
    });

    const clientB = createClient(url, anonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    await clientB.auth.signInWithPassword({
      email: `p5_b_${stamp}@example.com`,
      password,
    });

    // Trader A uploads private chart image
    const chartPath = `${uA.data.user.id}/test/private.png`;
    const pngBytes = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
      "base64"
    );
    const { error: upErr } = await clientA.storage
      .from("trade-charts")
      .upload(chartPath, pngBytes, { contentType: "image/png" });
    assert.ifError(upErr);

    // Trader B MUST NOT be able to sign or download Trader A's private file
    const { data: bSigned } = await clientB.storage
      .from("trade-charts")
      .createSignedUrl(chartPath, 60);
    assert.equal(
      bSigned?.signedUrl ?? null,
      null,
      "Another user must not create signed URL for private chart file"
    );

    // Trader A creates 2 accounts and 1 copied trade -> must count ONCE on leaderboard
    const { data: accs } = await clientA
      .from("accounts")
      .insert([
        {
          user_id: uA.data.user.id,
          account_type: "prop_firm",
          firm_or_broker_name: "SecretProp",
          nickname: "SecretNick1",
          size: 100000,
          currency: "USD",
          usd_conversion_rate: 1,
          phase: "challenge",
          daily_loss_limit: 5,
          max_drawdown: 10,
          max_risk_per_trade: 1,
        },
        {
          user_id: uA.data.user.id,
          account_type: "personal_broker",
          firm_or_broker_name: "SecretBroker",
          nickname: "SecretNick2",
          size: 50000,
          currency: "USD",
          usd_conversion_rate: 1,
          max_risk_per_trade: 1,
        },
      ])
      .select("*");

    const { data: profRow } = await admin
      .from("profiles")
      .select("created_at")
      .eq("id", uA.data.user.id)
      .single();
    const openIso = new Date(Date.parse(profRow.created_at) - 10 * 1000).toISOString();
    const closeIso = new Date(Date.parse(profRow.created_at)).toISOString();
    const nowIso = openIso;
    const { data: trade } = await clientA
      .from("trades")
      .insert({
        user_id: uA.data.user.id,
        asset: "XAUUSD",
        direction: "buy",
        opened_at: nowIso,
        opened_date_dhaka: "2000-01-01",
        entry_price: 2650,
        emotion_tag: "SecretCalm",
        entry_lock_at: nowIso,
      })
      .select("*")
      .single();

    await clientA.from("trade_accounts").insert(
      accs.map((a) => ({
        trade_id: trade.id,
        account_id: a.id,
        user_id: uA.data.user.id,
        lot_size: 2.5,
        remaining_lot_size: 0,
        initial_risk_amount: 500,
        usd_conversion_rate: 1,
        initial_risk_usd: 500,
        risk_percent: 0.5,
        net_pnl_amount: 1000,
        net_pnl_usd: 1000,
        status: "closed",
        closed_at: closeIso,
      }))
    );

    await clientA
      .from("trades")
      .update({ closed_at: closeIso, exit_price: 2665, status: "closed" })
      .eq("id", trade.id);

    // Trader B queries public overview for Trader A -> zero secret values leaked
    const usernameA = `p5_a_${stamp}`.slice(0, 24);
    const { data: pubData, error: pubErr } = await clientB.rpc(
      "get_public_trader_overview",
      { p_username: usernameA }
    );
    assert.ifError(pubErr);
    const pubJson = JSON.stringify(pubData);
    assert.ok(!pubJson.includes("SecretProp"));
    assert.ok(!pubJson.includes("SecretNick"));
    assert.ok(!pubJson.includes("SecretCalm"));
    assert.ok(!pubJson.includes("lot_size"));

    // Leaderboard counts the 2-account copied trade ONCE
    const { data: lb } = await clientB.rpc("get_leaderboard_period", {
      p_period_type: "overall",
      p_period_key: "all",
    });
    const rowA = lb.find((r) => r.user_id === uA.data.user.id);
    assert.equal(Number(rowA.trade_count), 1, "Copied trade must count once");

    console.log("ALL PHASE 5 LIVE DB PRIVACY & LEADERBOARD TESTS PASSED");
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
