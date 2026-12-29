import { getActiveSessionsAt, SESSION_LABELS, type MarketSession } from "@/lib/analytics/sessions";
import type {
  DailyFeedback,
  DisciplineFlag,
  TradeWithDetails,
} from "@/lib/types/database";

export interface PositionSizeResult {
  riskAmountAccount: number;
  riskAmountUsd: number;
  lotSize: number;
}

export function calculatePositionSize(params: {
  accountSize: number;
  usdConversionRate: number;
  riskPercent: number;
  stopDistance: number;
  contractSize: number;
}): PositionSizeResult {
  const {
    accountSize,
    usdConversionRate,
    riskPercent,
    stopDistance,
    contractSize,
  } = params;

  if (
    accountSize <= 0 ||
    usdConversionRate <= 0 ||
    riskPercent <= 0 ||
    stopDistance <= 0 ||
    contractSize <= 0
  ) {
    return { riskAmountAccount: 0, riskAmountUsd: 0, lotSize: 0 };
  }

  const riskAmountAccount = accountSize * (riskPercent / 100);
  const riskAmountUsd = riskAmountAccount * usdConversionRate;
  const lotSize = riskAmountUsd / (stopDistance * contractSize);

  return {
    riskAmountAccount: Number(riskAmountAccount.toFixed(2)),
    riskAmountUsd: Number(riskAmountUsd.toFixed(2)),
    lotSize: Number(lotSize.toFixed(4)),
  };
}

export interface DailyLimitWarnings {
  tradesReached: boolean;
  lossRReached: boolean;
  tradesOpenedToday: number;
  lostRToday: number;
  maxTrades: number | null;
  maxLossR: number | null;
}

export function evaluateDailyLimitWarnings(params: {
  tradesOpenedToday: number;
  closedNetRToday: number;
  maxTrades: number | null;
  maxLossR: number | null;
}): DailyLimitWarnings {
  const lostRToday = Math.max(0, -params.closedNetRToday);
  const tradesReached =
    params.maxTrades !== null &&
    params.maxTrades > 0 &&
    params.tradesOpenedToday >= params.maxTrades;
  const lossRReached =
    params.maxLossR !== null &&
    params.maxLossR > 0 &&
    lostRToday >= params.maxLossR;

  return {
    tradesReached,
    lossRReached,
    tradesOpenedToday: params.tradesOpenedToday,
    lostRToday: Number(lostRToday.toFixed(2)),
    maxTrades: params.maxTrades,
    maxLossR: params.maxLossR,
  };
}

export interface WeeklyReviewSummary {
  weekStart: string;
  weekEnd: string;
  totalClosedTrades: number;
  totalOpenedTrades: number;
  netR: number;
  ruleCompliantCount: number;
  ruleViolationCount: number;
  ruleCompliantR: number;
  ruleViolationR: number;
  riskFollowedCount: number;
  riskNotFollowedCount: number;
  feedbackSubmittedCount: number;
  disciplineFlagsCount: number;
  bestSession: { label: string; netR: number } | null;
  worstSession: { label: string; netR: number } | null;
  bestAsset: { asset: string; netR: number } | null;
  worstAsset: { asset: string; netR: number } | null;
  bestTrade: { asset: string; netR: number } | null;
  worstTrade: { asset: string; netR: number } | null;
  topMistakes: Array<{ tag: string; count: number }>;
  highlights: string[];
  improvements: string[];
}

export function buildWeeklyReviewSummary(
  weekDates: string[],
  trades: TradeWithDetails[],
  feedbackList: DailyFeedback[],
  flags: DisciplineFlag[]
): WeeklyReviewSummary {
  const weekStart = weekDates[0];
  const weekEnd = weekDates[6];
  const inWeek = (d: string | null | undefined) =>
    Boolean(d && d >= weekStart && d <= weekEnd);

  const openedInWeek = trades.filter((t) => inWeek(t.opened_date_dhaka));
  const closedInWeek = trades.filter(
    (t) => t.status === "closed" && inWeek(t.closed_date_dhaka)
  );

  let netR = 0;
  let ruleCompliantCount = 0;
  let ruleViolationCount = 0;
  let ruleCompliantR = 0;
  let ruleViolationR = 0;
  let riskFollowedCount = 0;
  let riskNotFollowedCount = 0;

  const sessionR = new Map<string, number>();
  const assetR = new Map<string, number>();
  const mistakeCounts = new Map<string, number>();

  let bestTrade: { asset: string; netR: number } | null = null;
  let worstTrade: { asset: string; netR: number } | null = null;

  for (const t of closedInWeek) {
    const r = Number(t.net_r ?? 0);
    netR += r;

    if (t.is_rule_violation) {
      ruleViolationCount += 1;
      ruleViolationR += r;
    } else {
      ruleCompliantCount += 1;
      ruleCompliantR += r;
    }

    if (t.risk_followed) riskFollowedCount += 1;
    else riskNotFollowedCount += 1;

    assetR.set(t.asset, (assetR.get(t.asset) ?? 0) + r);

    const sessions = getActiveSessionsAt(new Date(t.opened_at));
    for (const s of sessions) {
      sessionR.set(s, (sessionR.get(s) ?? 0) + r);
    }

    for (const m of t.mistake_tags ?? []) {
      mistakeCounts.set(m, (mistakeCounts.get(m) ?? 0) + 1);
    }

    if (!bestTrade || r > bestTrade.netR) {
      bestTrade = { asset: t.asset, netR: Number(r.toFixed(2)) };
    }
    if (!worstTrade || r < worstTrade.netR) {
      worstTrade = { asset: t.asset, netR: Number(r.toFixed(2)) };
    }
  }

  const sessionEntries = Array.from(sessionR.entries()).map(([k, v]) => ({
    label: SESSION_LABELS[k as MarketSession] ?? k,
    netR: Number(v.toFixed(2)),
  }));
  sessionEntries.sort((a, b) => b.netR - a.netR);

  const assetEntries = Array.from(assetR.entries()).map(([asset, v]) => ({
    asset,
    netR: Number(v.toFixed(2)),
  }));
  assetEntries.sort((a, b) => b.netR - a.netR);

  const topMistakes = Array.from(mistakeCounts.entries())
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 5);

  const feedbackSubmittedCount = feedbackList.filter((f) =>
    inWeek(f.feedback_date)
  ).length;
  const disciplineFlagsCount = flags.filter((f) => inWeek(f.flag_date)).length;

  const highlights: string[] = [];
  const improvements: string[] = [];

  if (ruleCompliantCount > 0 && ruleViolationCount === 0) {
    highlights.push("100% rule compliance on closed trades this week.");
  } else if (ruleCompliantR > ruleViolationR) {
    highlights.push(
      `Rule-following trades produced ${ruleCompliantR >= 0 ? "+" : ""}${ruleCompliantR.toFixed(
        2
      )}R.`
    );
  }
  if (disciplineFlagsCount === 0 && feedbackSubmittedCount > 0) {
    highlights.push("Zero missed daily feedback discipline flags.");
  }
  if (sessionEntries[0] && sessionEntries[0].netR > 0) {
    highlights.push(
      `Strongest session: ${sessionEntries[0].label} (+${sessionEntries[0].netR.toFixed(2)}R).`
    );
  }

  if (ruleViolationCount > 0) {
    improvements.push(
      `${ruleViolationCount} rule-violation trade(s) (${ruleViolationR >= 0 ? "+" : ""}${ruleViolationR.toFixed(
        2
      )}R).`
    );
  }
  if (riskNotFollowedCount > 0) {
    improvements.push(
      `${riskNotFollowedCount} trade(s) broke risk management rules.`
    );
  }
  if (disciplineFlagsCount > 0) {
    improvements.push(
      `${disciplineFlagsCount} missed daily feedback flag(s) recorded.`
    );
  }
  if (topMistakes.length > 0) {
    improvements.push(
      `Most frequent mistake tag: ${topMistakes[0].tag} (${topMistakes[0].count}x).`
    );
  }

  return {
    weekStart,
    weekEnd,
    totalClosedTrades: closedInWeek.length,
    totalOpenedTrades: openedInWeek.length,
    netR: Number(netR.toFixed(2)),
    ruleCompliantCount,
    ruleViolationCount,
    ruleCompliantR: Number(ruleCompliantR.toFixed(2)),
    ruleViolationR: Number(ruleViolationR.toFixed(2)),
    riskFollowedCount,
    riskNotFollowedCount,
    feedbackSubmittedCount,
    disciplineFlagsCount,
    bestSession: sessionEntries[0] ?? null,
    worstSession:
      sessionEntries.length > 0
        ? sessionEntries[sessionEntries.length - 1]
        : null,
    bestAsset: assetEntries[0] ?? null,
    worstAsset:
      assetEntries.length > 0 ? assetEntries[assetEntries.length - 1] : null,
    bestTrade,
    worstTrade,
    topMistakes,
    highlights,
    improvements,
  };
}
