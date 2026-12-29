/**
 * Live Supabase integration test for Phase 2.
 * Requires .env.local configured and all migrations in supabase/migrations/ applied.
 *
 * Command: npm run test:live:phase2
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
  const email = `phase2_${stamp}@example.com`;
  const password = "TestPassword123!";
  let userId = null;

  try {
    const created = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: {
        username: `p2_${stamp}`.slice(0, 24),
        admin_notice_accepted: true,
      },
    });
    assert.ifError(created.error);
    userId = created.data.user.id;

    const client = createClient(url, anonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    await client.auth.signInWithPassword({ email, password });

    // Create 2 accounts
    const { data: acc1 } = await client
      .from("accounts")
      .insert({
        user_id: userId,
        account_type: "prop_firm",
        firm_or_broker_name: "FTMO",
        nickname: "Acc One",
        size: 100000,
        currency: "USD",
        usd_conversion_rate: 1,
        phase: "challenge",
        daily_loss_limit: 5,
        max_drawdown: 10,
        profit_target: 8,
        max_risk_per_trade: 1,
      })
      .select("*")
      .single();

    const { data: acc2 } = await client
      .from("accounts")
      .insert({
        user_id: userId,
        account_type: "personal_broker",
        firm_or_broker_name: "IC",
        nickname: "Acc Two",
        size: 50000,
        currency: "USD",
        usd_conversion_rate: 1,
        max_risk_per_trade: 1,
      })
      .select("*")
      .single();

    const { data: profRow } = await admin
      .from("profiles")
      .select("created_at")
      .eq("id", userId)
      .single();
    const serverNowMs = Date.parse(profRow.created_at);

    // Test No Strategy forces has_defined_edge = false and is_rule_violation = true
    const nowIso = new Date(serverNowMs - 10 * 1000).toISOString();
    const { data: trade, error: tErr } = await client
      .from("trades")
      .insert({
        user_id: userId,
        asset: "XAUUSD",
        direction: "buy",
        opened_at: nowIso,
        opened_date_dhaka: "2000-01-01",
        entry_price: 2650,
        strategy_version_id: null,
        has_defined_edge: true, // should be forced false by DB trigger
        entry_lock_at: nowIso,
      })
      .select("*")
      .single();
    assert.ifError(tErr);
    assert.equal(trade.has_defined_edge, false);
    assert.equal(trade.is_rule_violation, true);

    // Attach 2 accounts and verify multi-account risk & R recalculation
    const { error: taInsErr } = await client.from("trade_accounts").insert([
      {
        trade_id: trade.id,
        account_id: acc1.id,
        user_id: userId,
        lot_size: 1,
        remaining_lot_size: 1,
        initial_risk_amount: 500,
        usd_conversion_rate: 1,
        initial_risk_usd: 500,
        risk_percent: 0.5,
      },
      {
        trade_id: trade.id,
        account_id: acc2.id,
        user_id: userId,
        lot_size: 1,
        remaining_lot_size: 1,
        initial_risk_amount: 500,
        usd_conversion_rate: 1,
        initial_risk_usd: 500,
        risk_percent: 1,
      },
    ]);
    assert.ifError(taInsErr);

    const { data: taRows } = await client
      .from("trade_accounts")
      .select("*")
      .eq("trade_id", trade.id);

    // Partial close on Acc 1 (+1000) and Acc 2 (+500) -> total +1500 / 1000 = +1.5R win
    for (const ta of taRows) {
      const closeIso = new Date(serverNowMs).toISOString();
      const { error: pcErr } = await client.from("trade_partial_closes").insert({
        trade_id: trade.id,
        trade_account_id: ta.id,
        user_id: userId,
        closed_at: closeIso,
        closed_date_dhaka: "2000-01-01",
        exit_price: 2665,
        lot_size: 1,
        net_pnl_amount: ta.account_id === acc1.id ? 1000 : 500,
        net_pnl_usd: ta.account_id === acc1.id ? 1000 : 500,
        close_lock_at: closeIso,
      });
      assert.ifError(pcErr);
    }

    const { data: closedTrade } = await client
      .from("trades")
      .select("*")
      .eq("id", trade.id)
      .single();
    assert.equal(closedTrade.status, "closed");
    assert.equal(Number(closedTrade.net_r), 1.5);
    assert.equal(closedTrade.result, "win");

    // Account with trades cannot be deleted
    const { error: delAccErr } = await client
      .from("accounts")
      .delete()
      .eq("id", acc1.id);
    assert.ok(delAccErr, "Account with trades must not be deleted");

    // Backdated trade must be rejected by DB trigger
    const pastIso = new Date(serverNowMs - 48 * 60 * 60 * 1000).toISOString();
    const { error: backdatedErr } = await client.from("trades").insert({
      user_id: userId,
      asset: "EURUSD",
      direction: "sell",
      opened_at: pastIso,
      opened_date_dhaka: "2000-01-01",
      entry_price: 1.05,
      entry_lock_at: pastIso,
    });
    assert.ok(backdatedErr, "Backdated trade must be rejected by DB trigger");

    console.log("ALL PHASE 2 LIVE DB TESTS PASSED");
  } finally {
    if (userId) {
      await admin.auth.admin.deleteUser(userId);
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
