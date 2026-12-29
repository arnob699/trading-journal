import { describe, expect, it } from "vitest";
import { readFileSync } from "fs";
import path from "path";
import { dhakaDateTimeToUtc } from "@/lib/time/dhaka";
import {
  getActiveFeedbackWindow,
  isFeedbackRequiredForDate,
  isFeedbackWindowOpenForDate,
} from "@/lib/feedback/window";
import {
  buildCalendarDayMap,
  getMonthGridCells,
  getWeekDates,
} from "@/lib/calendar/aggregator";
import type {
  DailyFeedback,
  DisciplineFlag,
  TradeWithDetails,
} from "@/lib/types/database";

describe("Daily feedback 23:00-02:00 BST window & weekday/weekend rules", () => {
  it("keeps date D window open from 23:00 on D until 01:59:59 on D+1, then locks at 02:00", () => {
    const before = dhakaDateTimeToUtc("2026-12-28", "22:59:59");
    const openStart = dhakaDateTimeToUtc("2026-12-28", "23:00:00");
    const afterMidnight = dhakaDateTimeToUtc("2026-12-29", "01:30:00");
    const exactLock = dhakaDateTimeToUtc("2026-12-29", "02:00:00");

    expect(isFeedbackWindowOpenForDate("2026-12-28", before)).toBe(false);
    expect(isFeedbackWindowOpenForDate("2026-12-28", openStart)).toBe(true);
    expect(isFeedbackWindowOpenForDate("2026-12-28", afterMidnight)).toBe(true);
    expect(isFeedbackWindowOpenForDate("2026-12-28", exactLock)).toBe(false);

    const active = getActiveFeedbackWindow(afterMidnight);
    expect(active.isOpen).toBe(true);
    expect(active.activeDate).toBe("2026-12-28");
  });

  it("requires feedback Mon-Fri after first_feedback_required_date and weekends only with trades", () => {
    const firstReq = "2026-12-29";
    // Registration day (2026-12-28) exempt even if weekday
    expect(isFeedbackRequiredForDate("2026-12-28", firstReq, 2)).toBe(false);
    // Tuesday 2026-12-29 required even with 0 trades
    expect(isFeedbackRequiredForDate("2026-12-29", firstReq, 0)).toBe(true);
    // Saturday 2027-01-02 exempt with 0 trades, required with >= 1 trade
    expect(isFeedbackRequiredForDate("2027-01-02", firstReq, 0)).toBe(false);
    expect(isFeedbackRequiredForDate("2027-01-02", firstReq, 1)).toBe(true);
  });
});

describe("Calendar aggregation, colors, Monday-Sunday & separate flags", () => {
  it("attributes P&L to closing date, keeps discipline flag separate from green/grey days, and aligns Mon-Sun", () => {
    const trades = [
      {
        id: "t1",
        opened_date_dhaka: "2026-12-28",
        closed_date_dhaka: "2026-12-29",
        status: "closed",
        net_r: 1.5,
        total_initial_risk_usd: 1000,
        trade_accounts: [{ lot_size: 1.2 }],
        partial_closes: [],
        charts: [],
        rule_checks: [],
        mistake_tags: [],
        strategy_version: null,
      },
      {
        id: "t2",
        opened_date_dhaka: "2026-12-30",
        closed_date_dhaka: "2026-12-30",
        status: "closed",
        net_r: -0.8,
        total_initial_risk_usd: 1000,
        trade_accounts: [{ lot_size: 0.8 }],
        partial_closes: [],
        charts: [],
        rule_checks: [],
        mistake_tags: [],
        strategy_version: null,
      },
    ] as unknown as TradeWithDetails[];

    const flags: DisciplineFlag[] = [
      {
        id: "f1",
        user_id: "u1",
        flag_date: "2026-12-29",
        message: "You Broke Discipline on 2026-12-29",
        created_at: "2026-12-30T02:01:00Z",
      },
    ];
    const feedback: DailyFeedback[] = [];

    const map = buildCalendarDayMap(trades, feedback, flags);

    // Opened Dec 28 has 0 closed trades -> grey
    expect(map.get("2026-12-28")?.closedTradeCount).toBe(0);
    expect(map.get("2026-12-28")?.color).toBe("grey");

    // Closed Dec 29 is +1.5R (green) AND retains separate discipline flag
    expect(map.get("2026-12-29")?.netR).toBe(1.5);
    expect(map.get("2026-12-29")?.totalLots).toBe(1.2);
    expect(map.get("2026-12-29")?.color).toBe("green");
    expect(map.get("2026-12-29")?.disciplineFlag?.message).toBe(
      "You Broke Discipline on 2026-12-29"
    );

    // Closed Dec 30 is -0.8R (red)
    expect(map.get("2026-12-30")?.color).toBe("red");

    // Week containing 2026-12-30 (Wednesday) runs Mon 2026-12-28..Sun 2027-01-03
    const week = getWeekDates("2026-12-30");
    expect(week[0]).toBe("2026-12-28");
    expect(week[6]).toBe("2027-01-03");

    // Dec 2026 starts on Tuesday -> leading null on Monday
    const decCells = getMonthGridCells(2026, 12);
    expect(decCells[0]).toBeNull();
    expect(decCells[1]).toBe("2026-12-01");
  });
});

describe("Phase 3 SQL scheduled job invariants", () => {
  const migration = readFileSync(
    path.join(
      process.cwd(),
      "supabase/migrations/202612300002_phase3_jobs_and_calendar.sql"
    ),
    "utf8"
  );

  it("creates permanent discipline flags and skips banned days", () => {
    expect(migration).toContain("You Broke Discipline on ");
    expect(migration).toContain("v_was_banned");
    expect(migration).toContain("run_daily_feedback_reminders");
    expect(migration).toContain("run_discipline_flag_job");
  });
});
