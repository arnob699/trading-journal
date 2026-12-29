import Link from "next/link";
import { AlertTriangle, ArrowRight, Lock, Plus } from "lucide-react";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { requireSessionContext } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import {
  computeAccountMetrics,
  computeOverallSummary,
} from "@/lib/accounts/estimates";
import { toDhakaDateString } from "@/lib/time/dhaka";
import { fetchUserTrades } from "@/lib/trades/server-queries";
import { formatSignedR, rTextClass } from "@/lib/trades/calculations";
import {
  formatCurrency,
  formatPhaseLabel,
  formatSignedCurrency,
  pnlTextClass,
} from "@/lib/format";
import { SetupRequired } from "@/components/setup-required";
import { AppShell } from "@/components/app-shell";
import { CountdownBadge } from "@/components/ui/countdown-badge";
import type { AccountWithEstimates } from "@/lib/types/database";

export default async function HomePage() {
  if (!isSupabaseConfigured()) {
    return <SetupRequired />;
  }

  const { profile, user } = await requireSessionContext();
  const supabase = await createClient();

  const [accountsRes, trades] = await Promise.all([
    supabase.rpc("get_accounts_with_estimates"),
    fetchUserTrades(supabase, user.id, 40),
  ]);

  const accounts = (accountsRes.data ?? []) as AccountWithEstimates[];
  const summary = computeOverallSummary(accounts);
  const todayDhaka = toDhakaDateString(new Date());

  const openTrades = trades.filter((t) => t.status !== "closed");
  const closedTrades = trades.filter((t) => t.status === "closed");
  const todaysClosedTrades = closedTrades.filter(
    (t) => t.closed_date_dhaka === todayDhaka
  );
  const todaysR = todaysClosedTrades.reduce(
    (sum, t) => sum + Number(t.net_r ?? 0),
    0
  );

  const warnedAccounts = accounts
    .filter((a) => !a.is_breached)
    .map((a) => ({ account: a, metrics: computeAccountMetrics(a) }))
    .filter((x) => x.metrics.overallSeverity !== "normal");

  return (
    <AppShell profile={profile}>
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="text-base font-semibold text-[var(--text)]">
              Home
            </h1>
            <p className="text-xs text-[var(--muted)]">
              Open trades, lock countdowns, today&apos;s R, and account estimates (USD).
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
            <div className="text-[var(--muted)]">Open Positions</div>
            <div className="text-sm font-semibold text-[var(--text)] mt-0.5">
              {openTrades.length} open
            </div>
            <div className="text-[var(--muted)]">
              {closedTrades.length} closed logged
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
                    <th className="px-2 py-1.5 font-medium">Accounts</th>
                    <th className="px-2 py-1.5 font-medium">Entry</th>
                    <th className="px-2 py-1.5 font-medium">Initial Risk</th>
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
                      <td className="px-2 py-2 text-[var(--text-2)]">
                        {t.trade_accounts[0]?.account?.nickname ?? "Account"}
                        {t.trade_accounts.length > 1
                          ? ` +${t.trade_accounts.length - 1}`
                          : ""}
                      </td>
                      <td className="px-2 py-2 text-[var(--text)]">{t.entry_price}</td>
                      <td className="px-2 py-2 text-[var(--text)]">
                        {formatCurrency(t.total_initial_risk_usd, "USD")}
                      </td>
                      <td className="px-2 py-2">
                        <CountdownBadge lockAt={t.entry_lock_at} />
                      </td>
                      <td className="px-3 py-2 text-right">
                        <Link
                          href={`/trades/${t.id}`}
                          className="px-2.5 py-1 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] font-medium hover:border-[var(--accent)]"
                        >
                          Close / Edit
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
