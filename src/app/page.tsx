import Link from "next/link";
import { AlertTriangle, ArrowRight, Lock, Plus } from "lucide-react";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { requireSessionContext } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import {
  computeAccountMetrics,
  computeOverallSummary,
} from "@/lib/accounts/estimates";
import {
  formatCurrency,
  formatPhaseLabel,
  formatSignedCurrency,
  pnlTextClass,
} from "@/lib/format";
import { SetupRequired } from "@/components/setup-required";
import { AppShell } from "@/components/app-shell";
import type { AccountWithEstimates } from "@/lib/types/database";

export default async function HomePage() {
  if (!isSupabaseConfigured()) {
    return <SetupRequired />;
  }

  const { profile } = await requireSessionContext();
  const supabase = await createClient();
  const { data } = await supabase.rpc("get_accounts_with_estimates");
  const accounts = (data ?? []) as AccountWithEstimates[];
  const summary = computeOverallSummary(accounts);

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
              Overall Dashboard
            </h1>
            <p className="text-xs text-[var(--muted)]">
              All amounts reported in USD using your account conversion rates. Estimates based on logged closed trades.
            </p>
          </div>
          <Link
            href="/accounts?new=1"
            className="px-3 py-1.5 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] text-xs font-medium text-[var(--text)] inline-flex items-center gap-1.5 hover:border-[var(--accent)]"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Account</span>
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
            <div className="text-[var(--muted)]">Overall Balance (USD)</div>
            <div className="text-sm font-semibold text-[var(--text)] mt-0.5">
              {formatCurrency(summary.totalBalanceUsd, "USD")}
            </div>
            <div className="text-[var(--muted)]">
              Across {summary.totalAccounts} account{summary.totalAccounts === 1 ? "" : "s"}
            </div>
          </div>
          <div className="p-3">
            <div className="text-[var(--muted)]">Today&apos;s Closed P&amp;L</div>
            <div
              className={`text-sm font-semibold mt-0.5 ${pnlTextClass(
                summary.todayClosedPnlUsd
              )}`}
            >
              {formatSignedCurrency(summary.todayClosedPnlUsd, "USD")}
            </div>
            <div className="text-[var(--muted)]">Asia/Dhaka trading day</div>
          </div>
          <div className="p-3">
            <div className="text-[var(--muted)]">Total Closed P&amp;L</div>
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
            <div className="text-[var(--muted)]">Account Health</div>
            <div className="text-sm font-semibold text-[var(--text)] mt-0.5">
              {summary.activeAccounts} active
            </div>
            <div className="text-[var(--muted)]">
              {summary.breachedAccounts} permanently breached
            </div>
          </div>
        </div>

        {/* Accounts Overview */}
        {accounts.length === 0 ? (
          <div className="border border-[var(--border)] bg-[var(--surface)] rounded-[6px] p-8 text-center space-y-2">
            <div className="text-sm font-medium text-[var(--text)]">
              Welcome, @{profile.username}
            </div>
            <p className="text-xs text-[var(--muted)] max-w-md mx-auto">
              Start by adding your Prop Firm or Personal Broker accounts. Strategy library, trade logging, edit locks, and daily feedback will build on top of these accounts in subsequent phases.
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
