/**
 * Live Supabase integration test for Phase 1.
 * Run after setting NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY,
 * and SUPABASE_SERVICE_ROLE_KEY in .env.local and applying supabase/migrations/*.sql.
 *
 * Command: npm run test:live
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
  console.error(
    "Missing NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, or SUPABASE_SERVICE_ROLE_KEY."
  );
  process.exit(1);
}

const admin = createClient(url, serviceKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

async function main() {
  const stamp = Date.now();
  const emailA = `phase1_a_${stamp}@example.com`;
  const emailB = `phase1_b_${stamp}@example.com`;
  const password = "TestPassword123!";

  const createdUsers = [];
  try {
    // 1. Signup attempts to inject admin role -> DB trigger must force 'trader'
    const userA = await admin.auth.admin.createUser({
      email: emailA,
      password,
      email_confirm: true,
      user_metadata: {
        username: `trader_a_${stamp}`.slice(0, 24),
        role: "admin",
        admin_notice_accepted: true,
      },
    });
    assert.ifError(userA.error);
    createdUsers.push(userA.data.user.id);

    const userB = await admin.auth.admin.createUser({
      email: emailB,
      password,
      email_confirm: true,
      user_metadata: {
        username: `trader_b_${stamp}`.slice(0, 24),
        admin_notice_accepted: true,
      },
    });
    assert.ifError(userB.error);
    createdUsers.push(userB.data.user.id);

    const { data: profA } = await admin
      .from("profiles")
      .select("role")
      .eq("id", userA.data.user.id)
      .single();
    assert.equal(profA.role, "trader", "Signup must never assign admin role");

    // 2. Sign in as Trader A and Trader B
    const clientA = createClient(url, anonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    await clientA.auth.signInWithPassword({ email: emailA, password });

    const clientB = createClient(url, anonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    await clientB.auth.signInWithPassword({ email: emailB, password });

    // 3. Trader A creates an account; Trader B cannot read it (RLS)
    const { data: acc, error: accErr } = await clientA
      .from("accounts")
      .insert({
        user_id: userA.data.user.id,
        account_type: "prop_firm",
        firm_or_broker_name: "FTMO",
        nickname: "Phase1 Live Test",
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
    assert.ifError(accErr);

    const { data: bRead } = await clientB
      .from("accounts")
      .select("*")
      .eq("id", acc.id);
    assert.equal(bRead.length, 0, "Another user must not read private accounts");

    // 4. Direct client REST PATCH cannot mark account breached without password RPC
    const { error: directBreachErr } = await clientA
      .from("accounts")
      .update({ is_breached: true })
      .eq("id", acc.id);
    assert.ok(directBreachErr, "Direct REST breach without password check must fail");

    // 5. Verified breach RPC marks permanently breached; neither user nor admin can reverse it
    const { data: breached, error: rpcErr } = await admin.rpc(
      "mark_account_breached_verified",
      {
        p_account_id: acc.id,
        p_user_id: userA.data.user.id,
      }
    );
    assert.ifError(rpcErr);
    assert.equal(breached.is_breached, true);

    const { error: unbreachUserErr } = await clientA
      .from("accounts")
      .update({ is_breached: false })
      .eq("id", acc.id);
    assert.ok(unbreachUserErr, "User cannot reverse breach");

    const { error: unbreachAdminErr } = await admin
      .from("accounts")
      .update({ is_breached: false, breached_at: null })
      .eq("id", acc.id);
    assert.ok(unbreachAdminErr, "Admin cannot reverse breach");

    console.log("ALL PHASE 1 LIVE DB TESTS PASSED");
  } finally {
    for (const id of createdUsers) {
      await admin.auth.admin.deleteUser(id);
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
