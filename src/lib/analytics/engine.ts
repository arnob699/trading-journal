import { toDhakaParts } from "@/lib/time/dhaka";
import type {
  TradeDirection,
  TradeResult,
  TradeWithDetails,
} from "@/lib/types/database";
import {
  getActiveSessionsAt,
  matchesSession,
  matchesTimeOfDayRange,
  type MarketSession,
} from "./sessions";

export interface AnalyticsFilters {
  fromDate: string; // YYYY-MM-DD or ""
  toDate: string; // YYYY-MM-DD or ""
  accountId: string; // "all" or uuid
  strategyId: string; // "all" | "none" | strategy_id uuid
  asset: string; // "all" or asset symbol
  direction: "all" | TradeDirection;
  result: "all" | TradeResult;
  session: "all" | MarketSession;
  timeFrom: string; // HH:MM or ""
  timeTo: string; // HH:MM or ""
}

export const DEFAULT_FILTERS: AnalyticsFilters = {
  fromDate: "",
  toDate: "",
  accountId: "all",
  strategyId: "all",
  asset: "all",
  direction: "all",
  result: "all",
  session: "all",
  timeFrom: "",
  timeTo: "",
};

export interface GroupStats {
  key: string;
  label: string;
  totalTrades: number;
  decidedTrades: number; // wins + losses (win rate denominator)
  wins: number;
  losses: number;
  breakevens: number;
  winRatePct: number | null;
  tooSmallSample: boolean; // totalTrades < 20
  netR: number;
  netMoney: number;
  avgR: number;
}

export interface MonthlyPoint {
  month: string; // YYYY-MM
  netR: number;
  netMoney: number;
  tradeCount: number;
}

export interface EquityPoint {
  index: number;
  date: string;
  asset: string;
  tradeR: number;
  cumulativeR: number;
}

export interface AnalyticsResult {
  closedCount: number;
  wins: number;
  losses: number;
  breakevens: number;
  winRatePct: number | null;
  tooSmallSample: boolean;
  netR: number;
  netMoney: number;
  moneyCurrency: string;
  expectancyR: number;
  profitFactor: number | null;
  avgWinningR: number | null;
  avgLosingR: number | null;
  maxDrawdownR: number;
  currentStreak: { type: "win" | "loss" | "none"; count: number };
  longestWinStreak: number;
  longestLossStreak: number;
  avgHoldingMinutesWinners: number | null;
  avgHoldingMinutesLosers: number | null;
  monthlySeries: MonthlyPoint[];
  equityCurve: EquityPoint[];
  byStrategy: GroupStats[];
  byHoldingBucket: GroupStats[];
  bySession: GroupStats[];
  byHour: GroupStats[];
  byWeekday: GroupStats[];
  byAsset: GroupStats[];
  ruleComparison: { following: GroupStats; violation: GroupStats };
  edgeComparison: { backtested: GroupStats; notBacktested: GroupStats };
  riskComparison: { followed: GroupStats; notFollowed: GroupStats };
}

export interface NormalizedTradeMetric {
  trade: TradeWithDetails;
  netR: number;
  netMoney: number;
  result: TradeResult;
  holdingMinutes: number;
  openedHourDhaka: number;
  openedWeekdayDhaka: number; // 1=Mon..7=Sun
  closedMonthDhaka: string;
}

export const HOLDING_BUCKETS = [
  { key: "under_5m", label: "Under 5m", min: 0, max: 5 },
  { key: "5_15m", label: "5-15m", min: 5, max: 15 },
  { key: "15_60m", label: "15-60m", min: 15, max: 60 },
  { key: "1_4h", label: "1-4h", min: 60, max: 240 },
  { key: "4_24h", label: "4-24h", min: 240, max: 1440 },
  { key: "over_1d", label: "Over 1 day", min: 1440, max: Infinity },
] as const;

const WEEKDAY_LABELS = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
];

function classifyResult(r: number): TradeResult {
  if (r > 0.1) return "win";
  if (r < -0.1) return "loss";
  return "breakeven";
}

function summarizeGroup(
  key: string,
  label: string,
  rows: NormalizedTradeMetric[]
): GroupStats {
  let wins = 0;
  let losses = 0;
  let breakevens = 0;
  let netR = 0;
  let netMoney = 0;

  for (const row of rows) {
    netR += row.netR;
    netMoney += row.netMoney;
    if (row.result === "win") wins += 1;
    else if (row.result === "loss") losses += 1;
    else breakevens += 1;
  }

  const totalTrades = rows.length;
  const decidedTrades = wins + losses;
  const winRatePct =
    decidedTrades > 0 ? Number(((wins / decidedTrades) * 100).toFixed(1)) : null;

  return {
    key,
    label,
    totalTrades,
    decidedTrades,
    wins,
    losses,
    breakevens,
    winRatePct,
    tooSmallSample: totalTrades < 20,
    netR: Number(netR.toFixed(2)),
    netMoney: Number(netMoney.toFixed(2)),
    avgR: totalTrades > 0 ? Number((netR / totalTrades).toFixed(2)) : 0,
  };
}

export function formatHoldingDuration(minutes: number | null): string {
  if (minutes === null || !Number.isFinite(minutes)) return "—";
  const rounded = Math.max(0, Math.round(minutes));
  if (rounded < 60) return `${rounded}m`;
  const hours = Math.floor(rounded / 60);
  const remMin = rounded % 60;
  if (hours < 24) {
    return remMin > 0 ? `${hours}h ${remMin}m` : `${hours}h`;
  }
  const days = Math.floor(hours / 24);
  const remHours = hours % 24;
  return remHours > 0 ? `${days}d ${remHours}h` : `${days}d`;
}

export function filterAndNormalizeTrades(
  trades: TradeWithDetails[],
  filters: AnalyticsFilters
): NormalizedTradeMetric[] {
  const closed = trades.filter(
    (t) => t.status === "closed" && t.closed_at !== null
  );

  const normalized: NormalizedTradeMetric[] = [];

  for (const t of closed) {
    if (filters.fromDate && t.opened_date_dhaka < filters.fromDate) continue;
    if (filters.toDate && t.opened_date_dhaka > filters.toDate) continue;
    if (filters.asset !== "all" && t.asset !== filters.asset) continue;
    if (filters.direction !== "all" && t.direction !== filters.direction) continue;

    if (filters.strategyId === "none" && t.strategy_version_id !== null) continue;
    if (
      filters.strategyId !== "all" &&
      filters.strategyId !== "none" &&
      t.strategy_version?.strategy_id !== filters.strategyId
    ) {
      continue;
    }

    if (!matchesSession(t.opened_at, filters.session)) continue;
    if (!matchesTimeOfDayRange(t.opened_at, filters.timeFrom, filters.timeTo)) {
      continue;
    }

    let netR = Number(t.net_r ?? 0);
    let netMoney = Number(t.total_net_pnl_usd ?? 0);

    if (filters.accountId !== "all") {
      const ta = t.trade_accounts.find(
        (x) => x.account_id === filters.accountId
      );
      if (!ta) continue;
      const risk = Number(ta.initial_risk_amount);
      const pnl = Number(ta.net_pnl_amount ?? 0);
      netR = risk > 0 ? Number((pnl / risk).toFixed(4)) : 0;
      netMoney = pnl;
    }

    const result = classifyResult(netR);
    if (filters.result !== "all" && result !== filters.result) continue;

    const openedMs = new Date(t.opened_at).getTime();
    const closedMs = new Date(t.closed_at!).getTime();
    const holdingMinutes = Math.max(0, (closedMs - openedMs) / 60000);

    const openParts = toDhakaParts(new Date(t.opened_at));
    const closedMonthDhaka = (t.closed_date_dhaka ?? openParts.dateStr).slice(0, 7);

    normalized.push({
      trade: t,
      netR,
      netMoney,
      result,
      holdingMinutes,
      openedHourDhaka: openParts.hour,
      openedWeekdayDhaka: openParts.isoWeekday,
      closedMonthDhaka,
    });
  }

  return normalized;
}

export function computeAnalytics(
  trades: TradeWithDetails[],
  filters: AnalyticsFilters,
  moneyCurrency = "USD"
): AnalyticsResult {
  const rows = filterAndNormalizeTrades(trades, filters);

  const sortedByClose = [...rows].sort(
    (a, b) =>
      new Date(a.trade.closed_at!).getTime() -
      new Date(b.trade.closed_at!).getTime()
  );

  let wins = 0;
  let losses = 0;
  let breakevens = 0;
  let totalR = 0;
  let totalMoney = 0;
  let grossWinR = 0;
  let grossLossR = 0;
  let sumWinR = 0;
  let sumLossR = 0;
  let winHoldSum = 0;
  let lossHoldSum = 0;

  let runningR = 0;
  let peakR = 0;
  let maxDrawdownR = 0;

  let curStreakType: "win" | "loss" | "none" = "none";
  let curStreakCount = 0;
  let longestWinStreak = 0;
  let longestLossStreak = 0;

  const equityCurve: EquityPoint[] = [];

  sortedByClose.forEach((row, idx) => {
    totalR += row.netR;
    totalMoney += row.netMoney;
    runningR += row.netR;
    if (runningR > peakR) peakR = runningR;
    const dd = runningR - peakR;
    if (dd < maxDrawdownR) maxDrawdownR = dd;

    equityCurve.push({
      index: idx + 1,
      date: row.trade.closed_date_dhaka ?? row.trade.opened_date_dhaka,
      asset: row.trade.asset,
      tradeR: Number(row.netR.toFixed(2)),
      cumulativeR: Number(runningR.toFixed(2)),
    });

    if (row.netR > 0) grossWinR += row.netR;
    if (row.netR < 0) grossLossR += Math.abs(row.netR);

    if (row.result === "win") {
      wins += 1;
      sumWinR += row.netR;
      winHoldSum += row.holdingMinutes;
      if (curStreakType === "win") curStreakCount += 1;
      else {
        curStreakType = "win";
        curStreakCount = 1;
      }
      if (curStreakCount > longestWinStreak) longestWinStreak = curStreakCount;
    } else if (row.result === "loss") {
      losses += 1;
      sumLossR += row.netR;
      lossHoldSum += row.holdingMinutes;
      if (curStreakType === "loss") curStreakCount += 1;
      else {
        curStreakType = "loss";
        curStreakCount = 1;
      }
      if (curStreakCount > longestLossStreak) {
        longestLossStreak = curStreakCount;
      }
    } else {
      breakevens += 1;
    }
  });

  const closedCount = rows.length;
  const decided = wins + losses;
  const winRatePct =
    decided > 0 ? Number(((wins / decided) * 100).toFixed(1)) : null;

  // Monthly breakdown
  const monthMap = new Map<string, MonthlyPoint>();
  for (const row of sortedByClose) {
    const existing = monthMap.get(row.closedMonthDhaka) ?? {
      month: row.closedMonthDhaka,
      netR: 0,
      netMoney: 0,
      tradeCount: 0,
    };
    existing.netR = Number((existing.netR + row.netR).toFixed(2));
    existing.netMoney = Number((existing.netMoney + row.netMoney).toFixed(2));
    existing.tradeCount += 1;
    monthMap.set(row.closedMonthDhaka, existing);
  }

  // Strategy breakdown
  const stratGroups = new Map<string, { label: string; rows: NormalizedTradeMetric[] }>();
  for (const row of rows) {
    const sid = row.trade.strategy_version?.strategy_id ?? "none";
    const sname = row.trade.strategy_version?.name ?? "No Strategy";
    const grp = stratGroups.get(sid) ?? { label: sname, rows: [] };
    grp.rows.push(row);
    stratGroups.set(sid, grp);
  }
  const byStrategy = Array.from(stratGroups.entries())
    .map(([k, v]) => summarizeGroup(k, v.label, v.rows))
    .sort((a, b) => b.netR - a.netR);

  // Holding time buckets
  const byHoldingBucket = HOLDING_BUCKETS.map((b) => {
    const bucketRows = rows.filter(
      (r) => r.holdingMinutes >= b.min && r.holdingMinutes < b.max
    );
    return summarizeGroup(b.key, b.label, bucketRows);
  });

  // Session breakdown (DST-aware)
  const sessionMap: Record<MarketSession | "off_session", NormalizedTradeMetric[]> = {
    asia: [],
    london: [],
    new_york: [],
    off_session: [],
  };
  for (const row of rows) {
    const active = getActiveSessionsAt(new Date(row.trade.opened_at));
    if (active.length === 0) {
      sessionMap.off_session.push(row);
    } else {
      for (const s of active) {
        sessionMap[s].push(row);
      }
    }
  }
  const bySession: GroupStats[] = [
    summarizeGroup("asia", "Asia (Tokyo)", sessionMap.asia),
    summarizeGroup("london", "London (UK DST)", sessionMap.london),
    summarizeGroup("new_york", "New York (NY DST)", sessionMap.new_york),
    summarizeGroup("off_session", "Off-Session", sessionMap.off_session),
  ];

  // Hour breakdown (00..23 Asia/Dhaka)
  const byHour = Array.from({ length: 24 }, (_, h) => {
    const label = `${String(h).padStart(2, "0")}:00`;
    const hourRows = rows.filter((r) => r.openedHourDhaka === h);
    return summarizeGroup(String(h), label, hourRows);
  }).filter((g) => g.totalTrades > 0);

  // Weekday breakdown (Mon..Sun)
  const byWeekday = WEEKDAY_LABELS.map((label, idx) => {
    const dayRows = rows.filter((r) => r.openedWeekdayDhaka === idx + 1);
    return summarizeGroup(String(idx + 1), label, dayRows);
  });

  // Asset breakdown
  const assetMap = new Map<string, NormalizedTradeMetric[]>();
  for (const row of rows) {
    const arr = assetMap.get(row.trade.asset) ?? [];
    arr.push(row);
    assetMap.set(row.trade.asset, arr);
  }
  const byAsset = Array.from(assetMap.entries())
    .map(([asset, assetRows]) => summarizeGroup(asset, asset, assetRows))
    .sort((a, b) => b.netR - a.netR);

  // Rule-following vs violation, Backtested vs not, Risk followed vs not
  const ruleComparison = {
    following: summarizeGroup(
      "rule_following",
      "Rule-Following",
      rows.filter((r) => !r.trade.is_rule_violation)
    ),
    violation: summarizeGroup(
      "rule_violation",
      "Rule Violation",
      rows.filter((r) => r.trade.is_rule_violation)
    ),
  };

  const edgeComparison = {
    backtested: summarizeGroup(
      "backtested",
      "Backtested Edge",
      rows.filter((r) => r.trade.has_defined_edge)
    ),
    notBacktested: summarizeGroup(
      "not_backtested",
      "Not Backtested",
      rows.filter((r) => !r.trade.has_defined_edge)
    ),
  };

  const riskComparison = {
    followed: summarizeGroup(
      "risk_followed",
      "Risk Followed",
      rows.filter((r) => r.trade.risk_followed)
    ),
    notFollowed: summarizeGroup(
      "risk_not_followed",
      "Risk Not Followed",
      rows.filter((r) => !r.trade.risk_followed)
    ),
  };

  return {
    closedCount,
    wins,
    losses,
    breakevens,
    winRatePct,
    tooSmallSample: closedCount < 20,
    netR: Number(totalR.toFixed(2)),
    netMoney: Number(totalMoney.toFixed(2)),
    moneyCurrency,
    expectancyR:
      closedCount > 0 ? Number((totalR / closedCount).toFixed(2)) : 0,
    profitFactor:
      grossLossR > 0
        ? Number((grossWinR / grossLossR).toFixed(2))
        : grossWinR > 0
        ? null
        : 0,
    avgWinningR: wins > 0 ? Number((sumWinR / wins).toFixed(2)) : null,
    avgLosingR: losses > 0 ? Number((sumLossR / losses).toFixed(2)) : null,
    maxDrawdownR: Number(maxDrawdownR.toFixed(2)),
    currentStreak: { type: curStreakType, count: curStreakCount },
    longestWinStreak,
    longestLossStreak,
    avgHoldingMinutesWinners: wins > 0 ? winHoldSum / wins : null,
    avgHoldingMinutesLosers: losses > 0 ? lossHoldSum / losses : null,
    monthlySeries: Array.from(monthMap.values()),
    equityCurve,
    byStrategy,
    byHoldingBucket,
    bySession,
    byHour,
    byWeekday,
    byAsset,
    ruleComparison,
    edgeComparison,
    riskComparison,
  };
}
