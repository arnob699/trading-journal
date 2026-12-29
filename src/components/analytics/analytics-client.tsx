"use client";

import React, { useMemo, useState } from "react";
import { AlertTriangle, Flag, RotateCcw } from "lucide-react";
import { computeAccountMetrics } from "@/lib/accounts/estimates";
import {
  computeAnalytics,
  DEFAULT_FILTERS,
  formatHoldingDuration,
  type AnalyticsFilters,
} from "@/lib/analytics/engine";
import { SESSION_LABELS, type MarketSession } from "@/lib/analytics/sessions";
import { formatCurrency, formatSignedCurrency, pnlTextClass } from "@/lib/format";
import { formatSignedR, rTextClass } from "@/lib/trades/calculations";
import type {
  AccountWithEstimates,
  DisciplineFlag,
  LoginStreakState,
  StrategyWithVersions,
  TradeDirection,
  TradeResult,
  TradeWithDetails,
} from "@/lib/types/database";
import { CumulativeRChart } from "./cumulative-r-chart";
import { GroupBreakdownTable, WinRateWithCount } from "./sample-badge";

export function AnalyticsClient({
  trades,
  accounts,
  strategies,
  flags,
  streak,
  initialAccountId,
}: {
  trades: TradeWithDetails[];
  accounts: AccountWithEstimates[];
  strategies: StrategyWithVersions[];
  flags: DisciplineFlag[];
  streak: LoginStreakState | null;
  initialAccountId?: string;
}) {
  const [filters, setFilters] = useState<AnalyticsFilters>(() => ({
    ...DEFAULT_FILTERS,
    accountId:
      initialAccountId && accounts.some((a) => a.id === initialAccountId)
        ? initialAccountId
        : "all",
  }));

  const selectedAccount = useMemo(
    () => accounts.find((a) => a.id === filters.accountId) ?? null,
    [accounts, filters.accountId]
  );

  const accountMetrics = useMemo(
    () => (selectedAccount ? computeAccountMetrics(selectedAccount) : null),
    [selectedAccount]
  );

  const assetOptions = useMemo(() => {
    const set = new Set<string>();
    for (const t of trades) set.add(t.asset);
    return Array.from(set).sort();
  }, [trades]);

  const currency = selectedAccount?.currency ?? "USD";
  const result = useMemo(
    () => computeAnalytics(trades, filters, currency),
    [trades, filters, currency]
  );

  const updateFilter = <K extends keyof AnalyticsFilters>(
    key: K,
    val: AnalyticsFilters[K]
  ) => {
    setFilters((prev) => ({ ...prev, [key]: val }));
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-base font-semibold text-[var(--text)]">
            {selectedAccount
              ? `Analytics — ${selectedAccount.nickname}`
              : "Overall Analytics"}
          </h1>
          <p className="text-xs text-[var(--muted)]">
            Time, date &amp; DST-aware session filters use opening time (Asia/Dhaka). Samples under 20 trades are marked too small to judge.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setFilters(DEFAULT_FILTERS)}
          className="px-2.5 py-1.5 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] text-xs text-[var(--text-2)] hover:text-[var(--text)] inline-flex items-center gap-1"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>Reset Filters</span>
        </button>
      </div>

      {/* Filters Grid */}
      <div className="border border-[var(--border)] bg-[var(--surface)] rounded-[6px] p-3.5 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 text-xs">
        <div>
          <label className="block text-[11px] text-[var(--muted)] mb-1">
            Account View
          </label>
          <select
            value={filters.accountId}
            onChange={(e) => updateFilter("accountId", e.target.value)}
            className="w-full px-2 py-1.5 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
          >
            <option value="all">Overall (All Accounts)</option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.nickname} ({a.currency})
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[11px] text-[var(--muted)] mb-1">
            From Date (Open)
          </label>
          <input
            type="date"
            value={filters.fromDate}
            onChange={(e) => updateFilter("fromDate", e.target.value)}
            className="w-full px-2 py-1.5 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] tabular"
          />
        </div>

        <div>
          <label className="block text-[11px] text-[var(--muted)] mb-1">
            To Date (Open)
          </label>
          <input
            type="date"
            value={filters.toDate}
            onChange={(e) => updateFilter("toDate", e.target.value)}
            className="w-full px-2 py-1.5 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] tabular"
          />
        </div>

        <div>
          <label className="block text-[11px] text-[var(--muted)] mb-1">
            Strategy
          </label>
          <select
            value={filters.strategyId}
            onChange={(e) => updateFilter("strategyId", e.target.value)}
            className="w-full px-2 py-1.5 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
          >
            <option value="all">All Strategies</option>
            <option value="none">No Strategy</option>
            {strategies.map((s) => (
              <option key={s.id} value={s.id}>
                {s.current_version?.name ?? "Strategy"}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[11px] text-[var(--muted)] mb-1">
            Asset
          </label>
          <select
            value={filters.asset}
            onChange={(e) => updateFilter("asset", e.target.value)}
            className="w-full px-2 py-1.5 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
          >
            <option value="all">All Assets</option>
            {assetOptions.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[11px] text-[var(--muted)] mb-1">
            Direction
          </label>
          <select
            value={filters.direction}
            onChange={(e) =>
              updateFilter("direction", e.target.value as "all" | TradeDirection)
            }
            className="w-full px-2 py-1.5 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
          >
            <option value="all">All</option>
            <option value="buy">Buy</option>
            <option value="sell">Sell</option>
          </select>
        </div>

        <div>
          <label className="block text-[11px] text-[var(--muted)] mb-1">
            Result
          </label>
          <select
            value={filters.result}
            onChange={(e) =>
              updateFilter("result", e.target.value as "all" | TradeResult)
            }
            className="w-full px-2 py-1.5 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
          >
            <option value="all">All</option>
            <option value="win">Win (&gt; +0.1R)</option>
            <option value="loss">Loss (&lt; -0.1R)</option>
            <option value="breakeven">Breakeven</option>
          </select>
        </div>

        <div>
          <label className="block text-[11px] text-[var(--muted)] mb-1">
            Session (DST-aware)
          </label>
          <select
            value={filters.session}
            onChange={(e) =>
              updateFilter("session", e.target.value as "all" | MarketSession)
            }
            className="w-full px-2 py-1.5 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
          >
            <option value="all">All Sessions</option>
            {(Object.keys(SESSION_LABELS) as MarketSession[]).map((key) => (
              <option key={key} value={key}>
                {SESSION_LABELS[key]}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[11px] text-[var(--muted)] mb-1">
            Time From (BST)
          </label>
          <input
            type="time"
            value={filters.timeFrom}
            onChange={(e) => updateFilter("timeFrom", e.target.value)}
            className="w-full px-2 py-1.5 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] tabular"
          />
        </div>

        <div>
          <label className="block text-[11px] text-[var(--muted)] mb-1">
            Time To (crosses midnight ok)
          </label>
          <input
            type="time"
            value={filters.timeTo}
            onChange={(e) => updateFilter("timeTo", e.target.value)}
            className="w-full px-2 py-1.5 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] tabular"
          />
        </div>
      </div>

      {/* Per-Account Target & Drawdown Estimates (when specific account selected) */}
      {selectedAccount && accountMetrics && (
        <div className="border border-[var(--border)] bg-[var(--surface)] rounded-[6px] p-3.5 space-y-2 text-xs tabular">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-[var(--text)]">
              {selectedAccount.nickname} Limits &amp; Target (Estimate based on logged closed trades)
            </span>
            {accountMetrics.overallSeverity !== "normal" &&
              !selectedAccount.is_breached && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[3px] border border-[var(--warn-border)] bg-[var(--warn-bg)] text-[var(--warn)] font-medium">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  <span>
                    {accountMetrics.overallSeverity === "critical_90"
                      ? "90%+ Drawdown Warning"
                      : "70%+ Drawdown Warning"}
                  </span>
                </span>
              )}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <span className="text-[var(--muted)]">Profit Target Progress: </span>
              <strong className="text-[var(--text)]">
                {accountMetrics.targetProgressPct !== null
                  ? `${accountMetrics.targetProgressPct.toFixed(1)}%`
                  : "Not set"}
              </strong>
            </div>
            <div>
              <span className="text-[var(--muted)]">Daily Remaining: </span>
              <strong className="text-[var(--text)]">
                {accountMetrics.dailyRemainingAmount !== null
                  ? formatCurrency(
                      accountMetrics.dailyRemainingAmount,
                      selectedAccount.currency
                    )
                  : "Not set"}
              </strong>
            </div>
            <div>
              <span className="text-[var(--muted)]">Total DD Remaining: </span>
              <strong className="text-[var(--text)]">
                {accountMetrics.totalRemainingAmount !== null
                  ? formatCurrency(
                      accountMetrics.totalRemainingAmount,
                      selectedAccount.currency
                    )
                  : "Not set"}
              </strong>
            </div>
          </div>
        </div>
      )}

      {/* Core KPI Strip */}
      <div className="border border-[var(--border)] bg-[var(--surface)] rounded-[6px] grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[var(--border)] text-xs tabular">
        <div className="p-3">
          <div className="text-[var(--muted)]">Net R</div>
          <div className={`text-sm font-semibold mt-0.5 ${rTextClass(result.netR)}`}>
            {result.closedCount > 0 ? formatSignedR(result.netR) : "0.00R"}
          </div>
          <div className="text-[var(--muted)]">
            {result.closedCount} closed ({result.wins}W / {result.losses}L /{" "}
            {result.breakevens}BE)
          </div>
        </div>

        <div className="p-3">
          <div className="text-[var(--muted)]">Net Money ({currency})</div>
          <div
            className={`text-sm font-semibold mt-0.5 ${pnlTextClass(
              result.netMoney
            )}`}
          >
            {formatSignedCurrency(result.netMoney, currency)}
          </div>
          <div className="text-[var(--muted)]">
            Expectancy: {formatSignedR(result.expectancyR)} / trade
          </div>
        </div>

        <div className="p-3">
          <div className="text-[var(--muted)]">Win Rate</div>
          <div className="mt-0.5">
            <WinRateWithCount
              winRatePct={result.winRatePct}
              totalTrades={result.closedCount}
            />
          </div>
          <div className="text-[var(--muted)] mt-0.5">
            PF:{" "}
            {result.profitFactor === null
              ? "∞"
              : result.profitFactor.toFixed(2)}
          </div>
        </div>

        <div className="p-3">
          <div className="text-[var(--muted)]">Avg Win / Avg Loss</div>
          <div className="text-sm font-semibold mt-0.5">
            <span className="text-[var(--pos)]">
              {result.avgWinningR !== null
                ? formatSignedR(result.avgWinningR)
                : "—"}
            </span>{" "}
            <span className="text-[var(--muted)]">/</span>{" "}
            <span className="text-[var(--neg)]">
              {result.avgLosingR !== null
                ? formatSignedR(result.avgLosingR)
                : "—"}
            </span>
          </div>
          <div className="text-[var(--muted)]">
            Max DD:{" "}
            <span className={rTextClass(result.maxDrawdownR)}>
              {result.maxDrawdownR < 0
                ? `${result.maxDrawdownR.toFixed(2)}R`
                : "0.00R"}
            </span>
          </div>
        </div>
      </div>

      {/* Streaks, Holding Time & Discipline Strip */}
      <div className="border border-[var(--border)] bg-[var(--surface)] rounded-[6px] grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-[var(--border)] text-xs tabular">
        <div className="p-3 space-y-1">
          <div className="text-[var(--muted)]">Trade Streaks</div>
          <div className="font-semibold text-[var(--text)]">
            Current:{" "}
            {result.currentStreak.type === "none"
              ? "—"
              : `${result.currentStreak.count} ${result.currentStreak.type}${
                  result.currentStreak.count === 1 ? "" : "s"
                }`}
          </div>
          <div className="text-[var(--muted)]">
            Best Win: {result.longestWinStreak} · Worst Loss:{" "}
            {result.longestLossStreak}
          </div>
        </div>

        <div className="p-3 space-y-1">
          <div className="text-[var(--muted)]">Average Holding Time</div>
          <div className="font-semibold text-[var(--text)]">
            Winners: {formatHoldingDuration(result.avgHoldingMinutesWinners)}
          </div>
          <div className="text-[var(--muted)]">
            Losers: {formatHoldingDuration(result.avgHoldingMinutesLosers)}
          </div>
        </div>

        <div className="p-3 space-y-1">
          <div className="text-[var(--muted)]">Discipline &amp; Feedback Streak</div>
          <div className="font-semibold text-[var(--text)] flex items-center gap-2">
            <span>
              Feedback Streak: {streak?.current_feedback_streak ?? 0}d (best{" "}
              {streak?.longest_feedback_streak ?? 0}d)
            </span>
          </div>
          <div className="text-[var(--muted)] flex items-center gap-1">
            <Flag className="w-3.5 h-3.5 text-[var(--warn)]" />
            <span>{flags.length} permanent discipline flag{flags.length === 1 ? "" : "s"}</span>
          </div>
        </div>
      </div>

      {/* Cumulative R Curve & Monthly Net R */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 items-start">
        <div className="lg:col-span-2">
          <CumulativeRChart
            points={result.equityCurve}
            title="Cumulative R Curve"
            maxDrawdownR={result.maxDrawdownR}
          />
        </div>

        <div className="border border-[var(--border)] bg-[var(--surface)] rounded-[6px] overflow-hidden text-xs tabular">
          <div className="px-3.5 py-2 bg-[var(--subtle)] border-b border-[var(--border-soft)] font-semibold text-[var(--text)]">
            Net R by Month
          </div>
          {result.monthlySeries.length === 0 ? (
            <div className="p-4 text-center text-[var(--muted)]">
              No monthly results yet.
            </div>
          ) : (
            <div className="divide-y divide-[var(--border-soft)]">
              {result.monthlySeries.map((m) => (
                <div
                  key={m.month}
                  className="px-3.5 py-2 flex items-center justify-between gap-2"
                >
                  <div>
                    <span className="font-medium text-[var(--text)]">
                      {m.month}
                    </span>
                    <span className="text-[var(--muted)] ml-2">
                      ({m.tradeCount}t)
                    </span>
                  </div>
                  <div className="text-right">
                    <span className={`font-semibold ${rTextClass(m.netR)}`}>
                      {formatSignedR(m.netR)}
                    </span>
                    <span className="text-[var(--muted)] ml-2">
                      {formatSignedCurrency(m.netMoney, currency)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Rule-Following, Edge & Risk Comparisons */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <GroupBreakdownTable
          title="Rule-Following vs Violation"
          rows={[result.ruleComparison.following, result.ruleComparison.violation]}
          currency={currency}
        />
        <GroupBreakdownTable
          title="Backtested vs Not Backtested"
          rows={[
            result.edgeComparison.backtested,
            result.edgeComparison.notBacktested,
          ]}
          currency={currency}
        />
        <GroupBreakdownTable
          title="Risk Followed vs Not"
          rows={[
            result.riskComparison.followed,
            result.riskComparison.notFollowed,
          ]}
          currency={currency}
        />
      </div>

      {/* Strategy & Holding Time Breakdowns */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        <GroupBreakdownTable
          title="Strategy-wise Performance"
          rows={result.byStrategy}
          currency={currency}
        />
        <GroupBreakdownTable
          title="Holding Time Buckets"
          rows={result.byHoldingBucket}
          currency={currency}
        />
      </div>

      {/* Session, Weekday, Asset, Hour Breakdowns */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        <GroupBreakdownTable
          title="Results by Session (DST-aware)"
          rows={result.bySession}
          currency={currency}
        />
        <GroupBreakdownTable
          title="Results by Weekday (Asia/Dhaka)"
          rows={result.byWeekday}
          currency={currency}
        />
        <GroupBreakdownTable
          title="Results by Asset"
          rows={result.byAsset}
          currency={currency}
        />
        <GroupBreakdownTable
          title="Results by Opening Hour (Asia/Dhaka)"
          rows={result.byHour}
          currency={currency}
        />
      </div>

      {/* Discipline Flags List */}
      {flags.length > 0 && (
        <div className="border border-[var(--warn-border)] bg-[var(--warn-bg)] rounded-[6px] p-3.5 text-xs space-y-1.5">
          <div className="font-semibold text-[var(--warn)] flex items-center gap-1.5">
            <Flag className="w-4 h-4" />
            <span>Discipline Flags</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1 text-[var(--warn)] tabular">
            {flags.map((fl) => (
              <div key={fl.id}>• {fl.message}</div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
