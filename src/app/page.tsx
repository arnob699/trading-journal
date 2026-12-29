import Link from "next/link";
import { AlertTriangle, ArrowRight, Flag, Lock, Plus } from "lucide-react";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { requireSessionContext } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import {
  computeAccountMetrics,
  computeOverallSummary,
} from "@/lib/accounts/estimates";
import { toDhakaDateString, toDhakaParts } from "@/lib/time/dhaka";
import { fetchUserTrades } from "@/lib/trades/server-queries";
import { formatSignedR, rTextClass } from "@/lib/trades/calculations";
import { buildCalendarDayMap, getMonthGridCells } from "@/lib/calendar/aggregator";
import { computeAnalytics, DEFAULT_FILTERS } from "@/lib/analytics/engine";
import { evaluateDailyLimitWarnings } from "@/lib/tools/calculations";
import { computeEffectiveLoginStreak } from "@/lib/streaks/badges";
import {
  formatCurrency,
  formatPhaseLabel,
  formatSignedCurrency,
  pnlTextClass,
} from "@/lib/format";
import { SetupRequired } from "@/components/setup-required";
import { AppShell } from "@/components/app-shell";
import { CountdownBadge } from "@/components/ui/countdown-badge";
import { HomeFeedbackBanner } from "@/components/feedback/home-feedback-banner";
import { HomeStreakBanner } from "@/components/streaks/home-streak-banner";
import { CumulativeRChart } from "@/components/analytics/cumulative-r-chart";
import type {
  AccountWithEstimates,
  DailyFeedback,
  DisciplineFlag,
  LoginStreakState,
} from "@/lib/types/database";

export default async function HomePage() {
  if (!isSupabaseConfigured()) {
    return <SetupRequired />;
  }

  const { profile, user } = await requireSessionContext();
  const supabase = await createClient();
  const now = new Date();
  const todayDhaka = toDhakaDateString(now);
  const dhakaParts = toDhakaParts(now);

  const [accountsRes, trades, fbRes, flagRes, streakRes] = await Promise.all([
    supabase.rpc("get_accounts_with_estimates"),
    fetchUserTrades(supabase, user.id, 120),
    supabase
      .from("daily_feedback")
      .select("*")
      .eq("user_id", user.id)
      .order("feedback_date", { ascending: false })
      .limit(60),
    supabase
      .from("discipline_flags")
      .select("*")
      .eq("user_id", user.id)
      .order("flag_date", { ascending: false })
      .limit(60),
    supabase
      .from("login_streaks")
      .select("*")
      .eq("user_id", user.id)
      .maybeSingle(),
  ]);

  const accounts = (accountsRes.data ?? []) as AccountWithEstimates[];
  const feedbackList = (fbRes.data ?? []) as DailyFeedback[];
  const flags = (flagRes.data ?? []) as DisciplineFlag[];
  const rawStreak = streakRes.data as LoginStreakState | null;
  const effectiveStreak = computeEffectiveLoginStreak({
    storedCurrentStreak: rawStreak?.current_streak ?? 0,
    storedLongestStreak: rawStreak?.longest_streak ?? 0,
    lastClaimedDate: rawStreak?.last_claimed_date ?? null,
    todayDhaka,
  });
  const summary = computeOverallSummary(accounts);

  const openTrades = trades.filter((t) => t.status !== "closed");
  const closedTrades = trades.filter((t) => t.status === "closed");
  const todaysClosedTrades = closedTrades.filter(
    (t) => t.closed_date_dhaka === todayDhaka
  );
  const todaysOpenedCount = trades.filter(
    (t) => t.opened_date_dhaka === todayDhaka
  ).length;
  const todaysR = todaysClosedTrades.reduce(
    (sum, t) => sum + Number(t.net_r ?? 0),
    0
  );
  const dailyWarnings = evaluateDailyLimitWarnings({
    tradesOpenedToday: todaysOpenedCount,
    closedNetRToday: todaysR,
    maxTrades: profile.daily_max_trades,
    maxLossR: profile.daily_max_loss_r,
  });

  const warnedAccounts = accounts
    .filter((a) => !a.is_breached)
    .map((a) => ({ account: a, metrics: computeAccountMetrics(a) }))
    .filter((x) => x.metrics.overallSeverity !== "normal");

  const dayMap = buildCalendarDayMap(trades, feedbackList, flags);
  const monthCells = getMonthGridCells(dhakaParts.year, dhakaParts.month);
  const overallAnalytics = computeAnalytics(trades, DEFAULT_FILTERS, "USD");

  return (
    <AppShell profile={profile}>
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="text-base font-semibold text-[var(--text)]">
              Home
            </h1>
            <p className="text-xs text-[var(--muted)]">
              Open trades, lock &amp; feedback countdowns, today&apos;s R, and drawdown warnings.
            </p>
          </div>
          <Link
            href="/trades/new"
            className="px-3 py-1.5 rounded-[4px] bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-xs font-medium inline-flex items-center gap-1.5"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Trade</span>
          </Link>
        </div>

        {/* Live Feedback Countdown Banner */}
        <HomeFeedbackBanner
          submittedDates={feedbackList.map((f) => f.feedback_date)}
        />

        {/* Daily Check-In Streak & Prominent Discipline Streak Strip */}
        <HomeStreakBanner
          todayDhaka={todayDhaka}
          initialClaimedToday={effectiveStreak.claimedToday}
          initialLoginCurrent={effectiveStreak.effectiveCurrentStreak}
          initialLoginLongest={effectiveStreak.longestStreak}
          feedbackCurrent={rawStreak?.current_feedback_streak ?? 0}
        />

        {/* Daily Personal Max Trades / Max Loss R Warnings (Non-Blocking) */}
        {(dailyWarnings.tradesReached || dailyWarnings.lossRReached) && (
          <div className="border border-[var(--warn-border)] bg-[var(--warn-bg)] text-[var(--warn)] rounded-[6px] p-3 text-xs space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold inline-flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>Personal Daily Limit Reached</span>
              </span>
              <Link href="/tools" className="underline tabular">
                Adjust Limits
              </Link>
            </div>
            {dailyWarnings.tradesReached && (
              <div className="tabular">
                Max trades reached today: {dailyWarnings.tradesOpenedToday} /{" "}
                {dailyWarnings.maxTrades} trades logged (Asia/Dhaka).
              </div>
            )}
            {dailyWarnings.lossRReached && (
              <div className="tabular">
                Max daily loss R reached today: -{dailyWarnings.lostRToday.toFixed(2)}R / -
                {dailyWarnings.maxLossR}R closed today.
              </div>
            )}
          </div>
        )}

        {/* 70% / 90% Limit Warnings */}
        {warnedAccounts.length > 0 && (
          <div className="space-y-2">
            {warnedAccounts.map(({ account, metrics }) => (
              <Link
                key={account.id}
                href={`/accounts/${account.id}`}
                className="block border border-[var(--warn-border)] bg-[var(--warn-bg)] text-[var(--warn)] rounded-[6px] p-3 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold inline-flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>
                      {account.nickname}:{" "}
                      {metrics.overallSeverity === "critical_90"
                        ? "90%+ limit reached"
                        : "70%+ limit warning"}
                    </span>
                  </span>
                  <span className="tabular underline">Inspect</span>
                </div>
                <div className="mt-0.5 opacity-90 tabular">
                  Estimate based on logged closed trades.
                </div>
              </Link>
            ))}
          </div>
        )}

        {/* Key Numbers Strip */}
        <div className="border border-[var(--border)] bg-[var(--surface)] rounded-[6px] grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[var(--border)] text-xs tabular">
          <div className="p-3">
            <div className="text-[var(--muted)]">Today&apos;s R</div>
            <div className={`text-sm font-semibold mt-0.5 ${rTextClass(todaysR)}`}>
              {todaysClosedTrades.length > 0 ? formatSignedR(todaysR) : "0.00R"}
            </div>
            <div className="text-[var(--muted)]">
              {todaysClosedTrades.length} closed today
            </div>
          </div>
          <div className="p-3">
            <div className="text-[var(--muted)]">Overall Balance (USD)</div>
            <div className="text-sm font-semibold text-[var(--text)] mt-0.5">
              {formatCurrency(summary.totalBalanceUsd, "USD")}
            </div>
            <div className="text-[var(--muted)]">
              {summary.activeAccounts} active · {summary.breachedAccounts} breached
            </div>
          </div>
          <div className="p-3">
            <div className="text-[var(--muted)]">Closed Net P&amp;L (USD)</div>
            <div
              className={`text-sm font-semibold mt-0.5 ${pnlTextClass(
                summary.totalClosedPnlUsd
              )}`}
            >
              {formatSignedCurrency(summary.totalClosedPnlUsd, "USD")}
            </div>
            <div className="text-[var(--muted)]">Estimate based on closed trades</div>
          </div>
          <div className="p-3">
            <div className="text-[var(--muted)]">Discipline Flags</div>
            <div className="text-sm font-semibold text-[var(--text)] mt-0.5">
              {flags.length} flag{flags.length === 1 ? "" : "s"}
            </div>
            <div className="text-[var(--muted)]">
              {openTrades.length} open · {closedTrades.length} closed
            </div>
          </div>
        </div>

        {/* Cumulative R Chart + Compact Calendar Split */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 items-start">
          <CumulativeRChart
            points={overallAnalytics.equityCurve}
            title="Cumulative R Curve"
            maxDrawdownR={overallAnalytics.maxDrawdownR}
          />

          {/* Current Month Compact P&L Calendar */}
          <div className="border border-[var(--border)] bg-[var(--surface)] rounded-[6px] p-3 space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-[var(--text)]">
                This Month Calendar
              </span>
              <Link
                href="/calendar"
                className="text-[var(--accent)] font-medium inline-flex items-center gap-1 hover:underline"
              >
                <span>Full calendar</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>
            <div className="grid grid-cols-7 gap-1 text-center text-[11px] text-[var(--muted)]">
              <span>M</span><span>T</span><span>W</span><span>T</span><span>F</span><span>S</span><span>S</span>
            </div>
            <div className="grid grid-cols-7 gap-1 tabular">
              {monthCells.map((d, i) => {
                if (!d) {
                  return (
                    <div
                      key={`m-empty-${i}`}
                      className="h-10 rounded-[3px] bg-[var(--subtle)]/40"
                    />
                  );
                }
                const info = dayMap.get(d);
                const dayNum = Number(d.split("-")[2]);
                const cls =
                  info?.color === "green"
                    ? "bg-[var(--pos-bg)] border-[var(--pos-border)] text-[var(--pos)]"
                    : info?.color === "red"
                    ? "bg-[var(--neg-bg)] border-[var(--neg-border)] text-[var(--neg)]"
                    : "bg-[var(--subtle)] border-[var(--border)] text-[var(--muted)]";
                return (
                  <Link
                    key={d}
                    href={`/calendar?date=${d}`}
                    className={`h-10 rounded-[3px] border px-1 py-0.5 flex flex-col justify-between ${cls}`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] text-[var(--text-2)]">{dayNum}</span>
                      {info?.disciplineFlag && (
                        <Flag className="w-2.5 h-2.5 text-[var(--warn)] fill-current" />
                      )}
                    </div>
                    <div className="text-[11px] font-semibold text-right truncate">
                      {info?.closedTradeCount ? formatSignedR(info.netR) : "—"}
                    </div>
                  </Link>
                );
              })}
            </div>
          </div>
        </div>

        {/* Open Trades */}
        <div className="border border-[var(--border)] bg-[var(--surface)] rounded-[6px] overflow-hidden">
          <div className="px-3.5 py-2.5 border-b border-[var(--border-soft)] flex items-center justify-between text-xs">
            <span className="font-semibold text-[var(--text)]">
              Open Trades ({openTrades.length})
            </span>
            <Link
              href="/trades"
              className="text-[var(--accent)] font-medium inline-flex items-center gap-1 hover:underline"
            >
              <span>All trades</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
          {openTrades.length === 0 ? (
            <div className="p-5 text-center text-xs text-[var(--muted)]">
              No open trades right now. Click Add Trade to log a position.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs tabular">
                <thead className="bg-[var(--subtle)] text-[var(--muted)] border-b border-[var(--border-soft)]">
                  <tr>
                    <th className="px-3 py-1.5 font-medium">Asset</th>
                    <th className="px-2 py-1.5 font-medium">Entry</th>
                    <th className="px-2 py-1.5 font-medium">Entry Lock</th>
                    <th className="px-3 py-1.5 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-soft)]">
                  {openTrades.map((t) => (
                    <tr key={t.id}>
                      <td className="px-3 py-2 font-medium text-[var(--text)]">
                        {t.asset}{" "}
                        <span className="px-1 py-0.5 rounded-[3px] border border-[var(--border)] bg-[var(--subtle)] text-[11px] uppercase text-[var(--text-2)]">
                          {t.direction}
                        </span>
                      </td>
                      <td className="px-2 py-2 text-[var(--text)]">{t.entry_price}</td>
                      <td className="px-2 py-2">
                        <CountdownBadge lockAt={t.entry_lock_at} />
                      </td>
                      <td className="px-3 py-2 text-right">
                        <Link
                          href={`/trades/${t.id}`}
                          className="px-2 py-1 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] font-medium hover:border-[var(--accent)]"
                        >
                          Close
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Accounts Overview */}
        {accounts.length === 0 ? (
          <div className="border border-[var(--border)] bg-[var(--surface)] rounded-[6px] p-8 text-center space-y-2">
            <div className="text-sm font-medium text-[var(--text)]">
              Welcome, @{profile.username}
            </div>
            <p className="text-xs text-[var(--muted)] max-w-md mx-auto">
              Start by adding your Prop Firm or Personal Broker accounts, then define your strategies and log trades under a minute.
            </p>
            <Link
              href="/accounts?new=1"
              className="mt-1 px-3 py-1.5 rounded-[4px] bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-medium inline-flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Your First Account</span>
            </Link>
          </div>
        ) : (
          <div className="border border-[var(--border)] bg-[var(--surface)] rounded-[6px] overflow-hidden">
            <div className="px-3.5 py-2.5 border-b border-[var(--border-soft)] flex items-center justify-between text-xs">
              <span className="font-semibold text-[var(--text)]">Your Accounts</span>
              <Link
                href="/accounts"
                className="text-[var(--accent)] font-medium inline-flex items-center gap-1 hover:underline"
              >
                <span>Manage all</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>
            <div className="divide-y divide-[var(--border-soft)] text-xs tabular">
              {accounts.map((acc) => {
                const m = computeAccountMetrics(acc);
                return (
                  <Link
                    key={acc.id}
                    href={`/accounts/${acc.id}`}
                    className="px-3.5 py-2.5 flex items-center justify-between gap-3 hover:bg-[var(--subtle)]/60 transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="font-medium text-[var(--text)] flex items-center gap-2">
                        <span className="truncate">{acc.nickname}</span>
                        {acc.is_breached && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[3px] border border-[var(--warn-border)] bg-[var(--warn-bg)] text-[var(--warn)] text-[11px]">
                            <Lock className="w-3 h-3" />
                            <span>Breached</span>
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-[var(--muted)]">
                        {acc.firm_or_broker_name} · {formatPhaseLabel(acc.phase)}
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <div
                        className={`font-semibold ${pnlTextClass(
                          m.closedPnlAmount
                        )}`}
                      >
                        {formatSignedCurrency(m.closedPnlAmount, acc.currency)}
                      </div>
                      <div className="text-[11px] text-[var(--muted)]">
                        Bal {formatCurrency(m.balanceAmount, acc.currency)}
                      </div>
                    </div>
                  </Link>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
