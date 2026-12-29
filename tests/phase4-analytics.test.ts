import { describe, expect, it } from "vitest";
import { dhakaDateTimeToUtc } from "@/lib/time/dhaka";
import {
  getActiveSessionsAt,
  matchesTimeOfDayRange,
} from "@/lib/analytics/sessions";
import {
  computeAnalytics,
  DEFAULT_FILTERS,
  formatHoldingDuration,
} from "@/lib/analytics/engine";
import type { TradeWithDetails } from "@/lib/types/database";

describe("DST-aware session detection & midnight-crossing time filters", () => {
  it("handles London winter GMT vs summer BST daylight saving transitions", () => {
    // 13:30 Asia/Dhaka === 07:30 UTC
    const winter = dhakaDateTimeToUtc("2026-01-15", "13:30:00"); // 07:30 GMT (before 08:00)
    const summer = dhakaDateTimeToUtc("2026-07-15", "13:30:00"); // 08:30 BST (inside 08:00-17:00)

    expect(getActiveSessionsAt(winter)).not.toContain("london");
    expect(getActiveSessionsAt(summer)).toContain("london");
  });

  it("handles New York winter EST vs summer EDT daylight saving transitions", () => {
    // 18:30 Asia/Dhaka === 12:30 UTC
    const winter = dhakaDateTimeToUtc("2026-01-15", "18:30:00"); // 07:30 EST (before 08:00)
    const summer = dhakaDateTimeToUtc("2026-07-15", "18:30:00"); // 08:30 EDT (inside 08:00-17:00)

    expect(getActiveSessionsAt(winter)).not.toContain("new_york");
    expect(getActiveSessionsAt(summer)).toContain("new_york");
  });

  it("matches time-of-day windows including ranges crossing midnight", () => {
    const t2230 = dhakaDateTimeToUtc("2026-12-28", "22:30:00").toISOString();
    const t0130 = dhakaDateTimeToUtc("2026-12-29", "01:30:00").toISOString();
    const t0215 = dhakaDateTimeToUtc("2026-12-29", "02:15:00").toISOString();
    const t1500 = dhakaDateTimeToUtc("2026-12-29", "15:00:00").toISOString();

    expect(matchesTimeOfDayRange(t2230, "22:00", "02:00")).toBe(true);
    expect(matchesTimeOfDayRange(t0130, "22:00", "02:00")).toBe(true);
    expect(matchesTimeOfDayRange(t0215, "22:00", "02:00")).toBe(false);
    expect(matchesTimeOfDayRange(t1500, "14:00", "16:00")).toBe(true);
    expect(matchesTimeOfDayRange(t0130, "14:00", "16:00")).toBe(false);
  });
});

describe("Analytics metrics, holding buckets, splits & sample size checks", () => {
  const mkTrade = (opts: {
    id: string;
    asset: string;
    opened: string;
    closed: string;
    netR: number;
    pnlUsd: number;
    ruleViolation?: boolean;
    edge?: boolean;
    riskFollowed?: boolean;
    strategyId?: string;
    strategyName?: string;
  }): TradeWithDetails =>
    ({
      id: opts.id,
      user_id: "u1",
      asset: opts.asset,
      direction: "buy",
      opened_at: opts.opened,
      opened_date_dhaka: opts.opened.slice(0, 10),
      entry_price: 100,
      stop_loss: null,
      take_profit: null,
      strategy_version_id: opts.strategyId ? "sv-1" : null,
      rule_checks: [],
      has_defined_edge: opts.edge ?? true,
      is_rule_violation: opts.ruleViolation ?? false,
      risk_followed: opts.riskFollowed ?? true,
      risk_limit_exceeded: false,
      emotion_tag: null,
      status: "closed",
      closed_at: opts.closed,
      closed_date_dhaka: opts.closed.slice(0, 10),
      exit_price: 105,
      mistake_tags: [],
      exit_notes: null,
      total_initial_risk_usd: 1000,
      total_net_pnl_usd: opts.pnlUsd,
      net_r: opts.netR,
      result: opts.netR > 0.1 ? "win" : opts.netR < -0.1 ? "loss" : "breakeven",
      entry_lock_at: opts.opened,
      close_lock_at: opts.closed,
      edited_by_admin: false,
      admin_edit_reason: null,
      created_at: opts.opened,
      updated_at: opts.closed,
      trade_accounts: [
        {
          id: `ta-${opts.id}-1`,
          trade_id: opts.id,
          account_id: "acc-1",
          user_id: "u1",
          lot_size: 1,
          remaining_lot_size: 0,
          initial_risk_amount: 500,
          usd_conversion_rate: 1,
          initial_risk_usd: 500,
          risk_percent: 0.5,
          exceeds_account_limit: false,
          net_pnl_amount: opts.pnlUsd * 0.5,
          net_pnl_usd: opts.pnlUsd * 0.5,
          status: "closed",
          closed_at: opts.closed,
        },
        {
          id: `ta-${opts.id}-2`,
          trade_id: opts.id,
          account_id: "acc-2",
          user_id: "u1",
          lot_size: 1,
          remaining_lot_size: 0,
          initial_risk_amount: 500,
          usd_conversion_rate: 1,
          initial_risk_usd: 500,
          risk_percent: 1,
          exceeds_account_limit: false,
          net_pnl_amount: opts.pnlUsd * 0.5,
          net_pnl_usd: opts.pnlUsd * 0.5,
          status: "closed",
          closed_at: opts.closed,
        },
      ],
      partial_closes: [],
      charts: [],
      strategy_version: opts.strategyId
        ? {
            id: "sv-1",
            strategy_id: opts.strategyId,
            version_number: 1,
            name: opts.strategyName ?? "London Break",
          }
        : null,
    }) as TradeWithDetails;

  const sampleTrades: TradeWithDetails[] = [
    // +2.0R win held 10m (5-15m bucket)
    mkTrade({
      id: "t1",
      asset: "XAUUSD",
      opened: dhakaDateTimeToUtc("2026-12-01", "14:00:00").toISOString(),
      closed: dhakaDateTimeToUtc("2026-12-01", "14:10:00").toISOString(),
      netR: 2.0,
      pnlUsd: 2000,
      strategyId: "strat-1",
      strategyName: "London Break",
    }),
    // -1.0R loss held 90m (1-4h bucket) with rule violation & no edge
    mkTrade({
      id: "t2",
      asset: "EURUSD",
      opened: dhakaDateTimeToUtc("2026-12-02", "15:00:00").toISOString(),
      closed: dhakaDateTimeToUtc("2026-12-02", "16:30:00").toISOString(),
      netR: -1.0,
      pnlUsd: -1000,
      ruleViolation: true,
      edge: false,
      riskFollowed: false,
    }),
    // +1.5R win held 2 days (Over 1 day bucket)
    mkTrade({
      id: "t3",
      asset: "XAUUSD",
      opened: dhakaDateTimeToUtc("2026-12-03", "15:00:00").toISOString(),
      closed: dhakaDateTimeToUtc("2026-12-05", "15:00:00").toISOString(),
      netR: 1.5,
      pnlUsd: 1500,
      strategyId: "strat-1",
      strategyName: "London Break",
    }),
  ];

  it("computes Net R, PF, Max DD, holding buckets, splits, and marks < 20 sample size", () => {
    const res = computeAnalytics(sampleTrades, DEFAULT_FILTERS, "USD");
    expect(res.closedCount).toBe(3); // copied trades still count once each
    expect(res.wins).toBe(2);
    expect(res.losses).toBe(1);
    expect(res.winRatePct).toBeCloseTo(66.7, 1);
    expect(res.tooSmallSample).toBe(true); // 3 < 20
    expect(res.netR).toBe(2.5);
    expect(res.netMoney).toBe(2500);
    expect(res.profitFactor).toBe(3.5);
    expect(res.avgWinningR).toBe(1.75);
    expect(res.avgLosingR).toBe(-1);
    expect(res.maxDrawdownR).toBe(-1);
    expect(res.longestWinStreak).toBe(1);
    expect(res.longestLossStreak).toBe(1);

    // Holding buckets
    expect(res.byHoldingBucket.find((b) => b.key === "5_15m")?.totalTrades).toBe(1);
    expect(res.byHoldingBucket.find((b) => b.key === "1_4h")?.totalTrades).toBe(1);
    expect(res.byHoldingBucket.find((b) => b.key === "over_1d")?.totalTrades).toBe(1);

    // Discipline & edge splits
    expect(res.ruleComparison.following.netR).toBe(3.5);
    expect(res.ruleComparison.violation.netR).toBe(-1);
    expect(res.edgeComparison.backtested.totalTrades).toBe(2);
    expect(res.riskComparison.notFollowed.totalTrades).toBe(1);
    expect(formatHoldingDuration(125)).toBe("2h 5m");
  });

  it("supports per-account view isolating account currency net money", () => {
    const res = computeAnalytics(
      sampleTrades,
      { ...DEFAULT_FILTERS, accountId: "acc-1" },
      "EUR"
    );
    expect(res.closedCount).toBe(3);
    expect(res.netMoney).toBe(1250);
    expect(res.moneyCurrency).toBe("EUR");
  });
});
