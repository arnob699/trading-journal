import { describe, expect, it } from "vitest";
import { readFileSync } from "fs";
import path from "path";
import { computeTradeLockAt, dhakaDateTimeToUtc } from "@/lib/time/dhaka";
import {
  computeMultiAccountR,
  computeRuleViolation,
  computeTradeResult,
  getTradingViewImageUrl,
  isEditableAtTime,
} from "@/lib/trades/calculations";
import {
  strategyInputSchema,
  tradeChartInputSchema,
} from "@/lib/validation/trades";

describe("Strategy validation & versioning rules", () => {
  it("requires 2 to 3 word strategy names", () => {
    const base = {
      description_bullets: ["Wait for sweep"],
      rules: [{ id: "r1", text: "15m BOS", required: true }],
      has_backtested_edge: true,
    };
    expect(
      strategyInputSchema.safeParse({ ...base, name: "Breakout" }).success
    ).toBe(false);
    expect(
      strategyInputSchema.safeParse({ ...base, name: "London Breakout" }).success
    ).toBe(true);
    expect(
      strategyInputSchema.safeParse({ ...base, name: "London Break Retest" })
        .success
    ).toBe(true);
    expect(
      strategyInputSchema.safeParse({
        ...base,
        name: "London New York Overlap Breakout",
      }).success
    ).toBe(false);
  });
});

describe("Rule violation, R calculation & win/loss thresholds", () => {
  it("flags rule violations when No Strategy or unchecked required rule", () => {
    expect(computeRuleViolation(null, [])).toBe(true);
    expect(
      computeRuleViolation("sv-1", [
        { rule_id: "1", text: "Req", required: true, checked: false },
        { rule_id: "2", text: "Opt", required: false, checked: true },
      ])
    ).toBe(true);
    expect(
      computeRuleViolation("sv-1", [
        { rule_id: "1", text: "Req", required: true, checked: true },
        { rule_id: "2", text: "Opt", required: false, checked: false },
      ])
    ).toBe(false);
  });

  it("computes multi-account R and classifies +0.1 / -0.1 thresholds", () => {
    expect(computeMultiAccountR(1500, 1000)).toBe(1.5);
    expect(computeTradeResult(0.11)).toBe("win");
    expect(computeTradeResult(0.1)).toBe("breakeven");
    expect(computeTradeResult(-0.1)).toBe("breakeven");
    expect(computeTradeResult(-0.11)).toBe("loss");
  });

  it("validates TradingView snapshot URLs and derives preview URL", () => {
    expect(
      tradeChartInputSchema.safeParse({
        phase: "open",
        source_type: "tradingview_link",
        tradingview_url: "https://www.tradingview.com/x/aB9cD2eF/",
      }).success
    ).toBe(true);
    expect(
      tradeChartInputSchema.safeParse({
        phase: "open",
        source_type: "tradingview_link",
        tradingview_url: "https://evil.example.com/x/aB9cD2eF/",
      }).success
    ).toBe(false);
    expect(
      getTradingViewImageUrl("https://www.tradingview.com/x/aB9cD2eF/")
    ).toBe("https://s3.tradingview.com/snapshots/a/aB9cD2eF.png");
  });
});

describe("02:00 deadline & midnight-crossing edit locks", () => {
  it("allows editing midnight-crossing trade opened >= 23:00 until 01:59:59 next day, locks at 02:00:00", () => {
    const opened = dhakaDateTimeToUtc("2026-12-28", "23:15:00");
    const lockAt = computeTradeLockAt(opened).toISOString();

    const at0145 = dhakaDateTimeToUtc("2026-12-29", "01:45:00");
    const at0200 = dhakaDateTimeToUtc("2026-12-29", "02:00:00");

    expect(isEditableAtTime(lockAt, at0145)).toBe(true);
    expect(isEditableAtTime(lockAt, at0200)).toBe(false);
  });

  it("locks trade opened before 23:00 strictly at 00:00:00 next day", () => {
    const opened = dhakaDateTimeToUtc("2026-12-28", "22:59:59");
    const lockAt = computeTradeLockAt(opened).toISOString();

    expect(
      isEditableAtTime(lockAt, dhakaDateTimeToUtc("2026-12-28", "23:59:59"))
    ).toBe(true);
    expect(
      isEditableAtTime(lockAt, dhakaDateTimeToUtc("2026-12-29", "00:00:00"))
    ).toBe(false);
  });
});

describe("Phase 2 SQL trigger invariants", () => {
  const migration = readFileSync(
    path.join(
      process.cwd(),
      "supabase/migrations/202612300001_phase2_trade_aggregates.sql"
    ),
    "utf8"
  );

  it("protects aggregate recalculation with pg_trigger_depth() > 0", () => {
    expect(migration).toContain("pg_trigger_depth() > 0");
    expect(migration).toContain("strategy_versions_name_words");
    expect(migration).toContain("Cannot set closing time into an already locked period");
  });
});
