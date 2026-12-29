import type { AccountWithEstimates } from "@/lib/types/database";

export type LimitSeverity = "normal" | "warning_70" | "critical_90";

export interface AccountComputedMetrics {
  balanceAmount: number;
  balanceUsd: number;
  closedPnlAmount: number;
  closedPnlUsd: number;
  todayClosedPnlAmount: number;
  todayClosedPnlUsd: number;
  targetAmount: number | null;
  targetProgressPct: number | null;
  dailyLossLimitAmount: number | null;
  dailyLossUsedAmount: number;
  dailyLossUsedPct: number;
  dailyRemainingAmount: number | null;
  dailySeverity: LimitSeverity;
  maxDrawdownAmount: number | null;
  totalDrawdownUsedAmount: number;
  totalDrawdownUsedPct: number;
  totalRemainingAmount: number | null;
  totalSeverity: LimitSeverity;
  overallSeverity: LimitSeverity;
}

export interface OverallAccountsSummary {
  totalAccounts: number;
  activeAccounts: number;
  breachedAccounts: number;
  totalSizeUsd: number;
  totalBalanceUsd: number;
  totalClosedPnlUsd: number;
  todayClosedPnlUsd: number;
  warningsCount: number;
}

function getSeverity(usedPct: number): LimitSeverity {
  if (usedPct >= 90) return "critical_90";
  if (usedPct >= 70) return "warning_70";
  return "normal";
}

function maxSeverity(a: LimitSeverity, b: LimitSeverity): LimitSeverity {
  if (a === "critical_90" || b === "critical_90") return "critical_90";
  if (a === "warning_70" || b === "warning_70") return "warning_70";
  return "normal";
}

/**
 * Computes account balance, target progress, and remaining daily/total drawdown.
 * All figures are estimates based on logged closed trades.
 */
export function computeAccountMetrics(acc: AccountWithEstimates): AccountComputedMetrics {
  const size = Number(acc.size);
  const rate = Number(acc.usd_conversion_rate);
  const closedPnlAmount = Number(acc.closed_pnl_amount || 0);
  const closedPnlUsd = Number(acc.closed_pnl_usd || 0);
  const todayClosedPnlAmount = Number(acc.today_closed_pnl_amount || 0);
  const todayClosedPnlUsd = Number(acc.today_closed_pnl_usd || 0);

  const balanceAmount = size + closedPnlAmount;
  const balanceUsd = size * rate + closedPnlUsd;

  const targetAmount =
    acc.profit_target !== null && Number(acc.profit_target) > 0
      ? size * (Number(acc.profit_target) / 100)
      : null;
  const targetProgressPct =
    targetAmount !== null && targetAmount > 0
      ? (closedPnlAmount / targetAmount) * 100
      : null;

  const dailyLossLimitAmount =
    acc.daily_loss_limit !== null && Number(acc.daily_loss_limit) > 0
      ? size * (Number(acc.daily_loss_limit) / 100)
      : null;
  const dailyLossUsedAmount = Math.max(0, -todayClosedPnlAmount);
  const dailyLossUsedPct =
    dailyLossLimitAmount !== null && dailyLossLimitAmount > 0
      ? (dailyLossUsedAmount / dailyLossLimitAmount) * 100
      : 0;
  const dailyRemainingAmount =
    dailyLossLimitAmount !== null
      ? Math.max(0, dailyLossLimitAmount - dailyLossUsedAmount)
      : null;
  const dailySeverity =
    dailyLossLimitAmount !== null ? getSeverity(dailyLossUsedPct) : "normal";

  const maxDrawdownAmount =
    acc.max_drawdown !== null && Number(acc.max_drawdown) > 0
      ? size * (Number(acc.max_drawdown) / 100)
      : null;
  const totalDrawdownUsedAmount = Math.max(0, -closedPnlAmount);
  const totalDrawdownUsedPct =
    maxDrawdownAmount !== null && maxDrawdownAmount > 0
      ? (totalDrawdownUsedAmount / maxDrawdownAmount) * 100
      : 0;
  const totalRemainingAmount =
    maxDrawdownAmount !== null
      ? Math.max(0, maxDrawdownAmount - totalDrawdownUsedAmount)
      : null;
  const totalSeverity =
    maxDrawdownAmount !== null ? getSeverity(totalDrawdownUsedPct) : "normal";

  return {
    balanceAmount,
    balanceUsd,
    closedPnlAmount,
    closedPnlUsd,
    todayClosedPnlAmount,
    todayClosedPnlUsd,
    targetAmount,
    targetProgressPct,
    dailyLossLimitAmount,
    dailyLossUsedAmount,
    dailyLossUsedPct,
    dailyRemainingAmount,
    dailySeverity,
    maxDrawdownAmount,
    totalDrawdownUsedAmount,
    totalDrawdownUsedPct,
    totalRemainingAmount,
    totalSeverity,
    overallSeverity: maxSeverity(dailySeverity, totalSeverity),
  };
}

export function computeOverallSummary(
  accounts: AccountWithEstimates[]
): OverallAccountsSummary {
  let totalSizeUsd = 0;
  let totalBalanceUsd = 0;
  let totalClosedPnlUsd = 0;
  let todayClosedPnlUsd = 0;
  let breachedAccounts = 0;
  let warningsCount = 0;

  for (const acc of accounts) {
    const m = computeAccountMetrics(acc);
    totalSizeUsd += Number(acc.size) * Number(acc.usd_conversion_rate);
    totalBalanceUsd += m.balanceUsd;
    totalClosedPnlUsd += m.closedPnlUsd;
    todayClosedPnlUsd += m.todayClosedPnlUsd;
    if (acc.is_breached) {
      breachedAccounts += 1;
    } else if (m.overallSeverity !== "normal") {
      warningsCount += 1;
    }
  }

  return {
    totalAccounts: accounts.length,
    activeAccounts: accounts.length - breachedAccounts,
    breachedAccounts,
    totalSizeUsd,
    totalBalanceUsd,
    totalClosedPnlUsd,
    todayClosedPnlUsd,
    warningsCount,
  };
}
