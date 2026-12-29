import { describe, expect, it } from "vitest";
import { readFileSync } from "fs";
import path from "path";
import {
  computeTradeLockAt,
  dhakaDateTimeToUtc,
  getFeedbackWindowBounds,
  toDhakaDateString,
  toDhakaParts,
} from "@/lib/time/dhaka";
import {
  accountInputSchema,
  breachAccountSchema,
  signupSchema,
} from "@/lib/validation/accounts";
import {
  computeAccountMetrics,
  computeOverallSummary,
} from "@/lib/accounts/estimates";
import type { AccountWithEstimates } from "@/lib/types/database";
import { normalizeSupabaseUrl, getSupabasePublicEnv } from "@/lib/supabase/env";

describe("Asia/Dhaka time & lock boundaries", () => {
  it("maps UTC timestamps accurately to Asia/Dhaka date and parts", () => {
    // 2026-12-28 18:30:00 UTC === 2026-12-29 00:30:00 Asia/Dhaka
    const utc = new Date("2026-12-28T18:30:00.000Z");
    expect(toDhakaDateString(utc)).toBe("2026-12-29");
    const parts = toDhakaParts(utc);
    expect(parts.hour).toBe(0);
    expect(parts.minute).toBe(30);
    expect(parts.isoWeekday).toBe(2); // Tuesday
  });

  it("locks trades opened before 23:00 BST at 00:00 BST next day (23:59:59 cutoff)", () => {
    const opened = dhakaDateTimeToUtc("2026-12-28", "22:59:59");
    const lockAt = computeTradeLockAt(opened);
    const expected = dhakaDateTimeToUtc("2026-12-29", "00:00:00");
    expect(lockAt.toISOString()).toBe(expected.toISOString());
  });

  it("extends lock to 02:00 BST next day for trades opened at or after 23:00 BST", () => {
    const openedAt23 = dhakaDateTimeToUtc("2026-12-28", "23:00:00");
    const openedAt2345 = dhakaDateTimeToUtc("2026-12-28", "23:45:10");
    const expected = dhakaDateTimeToUtc("2026-12-29", "02:00:00");
    expect(computeTradeLockAt(openedAt23).toISOString()).toBe(
      expected.toISOString()
    );
    expect(computeTradeLockAt(openedAt2345).toISOString()).toBe(
      expected.toISOString()
    );
  });

  it("computes the 3-hour daily feedback window (23:00 D to 02:00 D+1)", () => {
    const { opensAt, closesAt } = getFeedbackWindowBounds("2026-12-28");
    expect(closesAt.getTime() - opensAt.getTime()).toBe(3 * 60 * 60 * 1000);
  });
});

describe("Auth & account validation", () => {
  it("requires admin visibility acknowledgment at signup", () => {
    const res = signupSchema.safeParse({
      email: "trader@example.com",
      password: "Password123!",
      username: "trader_1",
      adminNoticeAccepted: false,
    });
    expect(res.success).toBe(false);
  });

  it("validates Prop Firm vs Personal Broker rules and USD conversion rate", () => {
    const missingPhase = accountInputSchema.safeParse({
      account_type: "prop_firm",
      firm_or_broker_name: "FTMO",
      nickname: "FTMO 100k",
      size: 100000,
      currency: "USD",
      usd_conversion_rate: 1,
      phase: null,
      daily_loss_limit: 5,
      max_drawdown: 10,
      profit_target: 8,
      max_risk_per_trade: 1,
    });
    expect(missingPhase.success).toBe(false);

    const eurPersonal = accountInputSchema.safeParse({
      account_type: "personal_broker",
      firm_or_broker_name: "IC Markets",
      nickname: "IC EUR",
      size: 50000,
      currency: "EUR",
      usd_conversion_rate: 1.08,
      phase: null,
      daily_loss_limit: null,
      max_drawdown: null,
      profit_target: null,
      max_risk_per_trade: 1,
    });
    expect(eurPersonal.success).toBe(true);
  });

  it("requires password to mark an account as breached", () => {
    expect(breachAccountSchema.safeParse({ password: "" }).success).toBe(false);
    expect(
      breachAccountSchema.safeParse({ password: "secret" }).success
    ).toBe(true);
  });
});

describe("Account estimates, 70%/90% warnings & USD reporting", () => {
  const baseAccount: AccountWithEstimates = {
    id: "acc-1",
    account_type: "prop_firm",
    firm_or_broker_name: "FTMO",
    nickname: "FTMO 100k",
    size: 100000,
    currency: "EUR",
    usd_conversion_rate: 1.1,
    phase: "challenge",
    daily_loss_limit: 5,
    max_drawdown: 10,
    profit_target: 8,
    max_risk_per_trade: 1,
    is_breached: false,
    breached_at: null,
    created_at: "2026-12-28T00:00:00Z",
    closed_pnl_amount: -3600,
    closed_pnl_usd: -3960,
    today_closed_pnl_amount: -3600,
    today_closed_pnl_usd: -3960,
    trade_count: 4,
    open_trade_count: 0,
  };

  it("flags 70% warning on daily drawdown (72% used)", () => {
    const m = computeAccountMetrics(baseAccount);
    expect(m.dailyLossUsedPct).toBeCloseTo(72, 4);
    expect(m.dailySeverity).toBe("warning_70");
    expect(m.totalSeverity).toBe("normal");
    expect(m.overallSeverity).toBe("warning_70");
  });

  it("flags 90% critical warning on daily and total drawdown", () => {
    const critical: AccountWithEstimates = {
      ...baseAccount,
      closed_pnl_amount: -9200,
      closed_pnl_usd: -10120,
      today_closed_pnl_amount: -4600,
      today_closed_pnl_usd: -5060,
    };
    const m = computeAccountMetrics(critical);
    expect(m.dailySeverity).toBe("critical_90");
    expect(m.totalSeverity).toBe("critical_90");
    expect(m.overallSeverity).toBe("critical_90");
  });

  it("aggregates overall USD totals across multi-currency accounts", () => {
    const acc2: AccountWithEstimates = {
      ...baseAccount,
      id: "acc-2",
      currency: "USD",
      usd_conversion_rate: 1,
      size: 50000,
      closed_pnl_amount: 2000,
      closed_pnl_usd: 2000,
      today_closed_pnl_amount: 500,
      today_closed_pnl_usd: 500,
      is_breached: true,
      breached_at: "2026-12-28T01:00:00Z",
    };
    const summary = computeOverallSummary([baseAccount, acc2]);
    expect(summary.totalSizeUsd).toBeCloseTo(160000, 2);
    expect(summary.totalClosedPnlUsd).toBeCloseTo(-1960, 2);
    expect(summary.todayClosedPnlUsd).toBeCloseTo(-3460, 2);
    expect(summary.activeAccounts).toBe(1);
    expect(summary.breachedAccounts).toBe(1);
    expect(summary.warningsCount).toBe(1);
  });
});

describe("Database migration invariants", () => {
  const migration2 = readFileSync(
    path.join(
      process.cwd(),
      "supabase/migrations/202612280002_triggers_and_rls.sql"
    ),
    "utf8"
  );
  const migration3 = readFileSync(
    path.join(
      process.cwd(),
      "supabase/migrations/202612280003_storage_and_rpcs.sql"
    ),
    "utf8"
  );

  it("enforces irreversible breach for every role including admin", () => {
    expect(migration2).toContain("IF OLD.is_breached = true THEN");
    expect(migration2).toContain(
      "Account breach is permanent and cannot be reversed"
    );
  });

  it("prevents deleting accounts with trades and blocks post-breach trades", () => {
    expect(migration2).toContain("Accounts with trades cannot be deleted");
    expect(migration2).toContain(
      "Breached account cannot take trades opened after breach time"
    );
  });

  it("forces trader role on signup and blocks client role escalation", () => {
    expect(migration2).toContain("'trader'");
    expect(migration2).toContain(
      "Role can only be assigned directly in the database"
    );
  });

  it("restricts breach verification RPC strictly to service_role", () => {
    expect(migration3).toContain(
      "REVOKE ALL ON FUNCTION public.mark_account_breached_verified(uuid, uuid) FROM PUBLIC, anon, authenticated;"
    );
    expect(migration3).toContain(
      "GRANT EXECUTE ON FUNCTION public.mark_account_breached_verified(uuid, uuid) TO service_role;"
    );
  });

  it("normalizes Supabase URLs pasted with /rest/v1/ or quotes to clean origin", () => {
    expect(normalizeSupabaseUrl("https://abcxyz.supabase.co/rest/v1/")).toBe(
      "https://abcxyz.supabase.co"
    );
    expect(normalizeSupabaseUrl('  "https://abcxyz.supabase.co/"  ')).toBe(
      "https://abcxyz.supabase.co"
    );

    const prevUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const prevKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    try {
      process.env.NEXT_PUBLIC_SUPABASE_URL = "https://demo.supabase.co/rest/v1/";
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = " sb_publishable_123 ";
      const env = getSupabasePublicEnv();
      expect(env.url).toBe("https://demo.supabase.co");
      expect(env.anonKey).toBe("sb_publishable_123");
    } finally {
      process.env.NEXT_PUBLIC_SUPABASE_URL = prevUrl;
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = prevKey;
    }
  });
});
