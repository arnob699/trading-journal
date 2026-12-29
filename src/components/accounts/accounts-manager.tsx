"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { AlertTriangle, Lock, Plus, X } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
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
import type { AccountWithEstimates } from "@/lib/types/database";
import { AccountForm } from "./account-form";

export function AccountsManager({
  initialAccounts,
  userId,
}: {
  initialAccounts: AccountWithEstimates[];
  userId: string;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [accounts, setAccounts] =
    useState<AccountWithEstimates[]>(initialAccounts);
  const [showCreate, setShowCreate] = useState(
    searchParams.get("new") === "1"
  );

  useEffect(() => {
    setAccounts(initialAccounts);
  }, [initialAccounts]);

  useEffect(() => {
    if (searchParams.get("new") === "1") {
      setShowCreate(true);
    }
  }, [searchParams]);

  const refreshAccounts = useCallback(async () => {
    const res = await fetch("/api/accounts");
    if (res.ok) {
      const json = await res.json();
      setAccounts(json.accounts);
    }
    router.refresh();
  }, [router]);

  useEffect(() => {
    const supabase = createClient();
    const channel = supabase
      .channel(`accounts-${userId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "accounts",
          filter: `user_id=eq.${userId}`,
        },
        () => {
          refreshAccounts();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [userId, refreshAccounts]);

  const summary = computeOverallSummary(accounts);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-base font-semibold text-[var(--text)]">
            Accounts &amp; Prop Firms
          </h1>
          <p className="text-xs text-[var(--muted)]">
            Progress and drawdown metrics are estimates based on logged closed trades (reported in USD).
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowCreate((v) => !v)}
          className="px-3 py-1.5 rounded-[4px] bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-xs font-medium inline-flex items-center gap-1.5"
        >
          {showCreate ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
          <span>{showCreate ? "Close Form" : "New Account"}</span>
        </button>
      </div>

      {/* Overall Summary Strip */}
      <div className="border border-[var(--border)] bg-[var(--surface)] rounded-[6px] grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[var(--border)] text-xs">
        <div className="p-3">
          <div className="text-[var(--muted)]">Combined Balance (USD)</div>
          <div className="text-sm font-semibold tabular text-[var(--text)] mt-0.5">
            {formatCurrency(summary.totalBalanceUsd, "USD")}
          </div>
          <div className="text-[var(--muted)] tabular">
            Initial {formatCurrency(summary.totalSizeUsd, "USD")}
          </div>
        </div>
        <div className="p-3">
          <div className="text-[var(--muted)]">Closed Net P&amp;L (USD)</div>
          <div
            className={`text-sm font-semibold tabular mt-0.5 ${pnlTextClass(
              summary.totalClosedPnlUsd
            )}`}
          >
            {formatSignedCurrency(summary.totalClosedPnlUsd, "USD")}
          </div>
          <div className="text-[var(--muted)]">Estimate from closed trades</div>
        </div>
        <div className="p-3">
          <div className="text-[var(--muted)]">Today&apos;s Closed P&amp;L (USD)</div>
          <div
            className={`text-sm font-semibold tabular mt-0.5 ${pnlTextClass(
              summary.todayClosedPnlUsd
            )}`}
          >
            {formatSignedCurrency(summary.todayClosedPnlUsd, "USD")}
          </div>
          <div className="text-[var(--muted)]">Asia/Dhaka day</div>
        </div>
        <div className="p-3">
          <div className="text-[var(--muted)]">Accounts Status</div>
          <div className="text-sm font-semibold tabular text-[var(--text)] mt-0.5">
            {summary.activeAccounts} active · {summary.breachedAccounts} breached
          </div>
          <div className="text-[var(--muted)]">
            {summary.warningsCount > 0
              ? `${summary.warningsCount} near limit (70%+)`
              : "No limit warnings"}
          </div>
        </div>
      </div>

      {/* Create Form */}
      {showCreate && (
        <div className="border border-[var(--border)] bg-[var(--surface)] rounded-[6px] p-4 space-y-3">
          <h2 className="text-xs font-semibold text-[var(--text)] border-b border-[var(--border-soft)] pb-2">
            Add Prop Firm or Personal Broker Account
          </h2>
          <AccountForm
            onSuccess={() => {
              setShowCreate(false);
              refreshAccounts();
            }}
            onCancel={() => setShowCreate(false)}
          />
        </div>
      )}

      {/* Accounts Table */}
      {accounts.length === 0 ? (
        <div className="border border-[var(--border)] bg-[var(--surface)] rounded-[6px] p-8 text-center space-y-2">
          <div className="text-sm font-medium text-[var(--text)]">
            No trading accounts added yet
          </div>
          <p className="text-xs text-[var(--muted)] max-w-md mx-auto">
            Add a Prop Firm or Personal Broker account to track profit targets, daily loss limits, maximum drawdown, and breach status.
          </p>
          <button
            type="button"
            onClick={() => setShowCreate(true)}
            className="mt-1 px-3 py-1.5 rounded-[4px] bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-medium inline-flex items-center gap-1"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add First Account</span>
          </button>
        </div>
      ) : (
        <div className="border border-[var(--border)] bg-[var(--surface)] rounded-[6px] overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs tabular">
              <thead className="bg-[var(--subtle)] text-[var(--muted)] border-b border-[var(--border-soft)]">
                <tr>
                  <th className="px-3 py-2 font-medium">Account</th>
                  <th className="px-2 py-2 font-medium">Type / Phase</th>
                  <th className="px-2 py-2 font-medium">Size</th>
                  <th className="px-2 py-2 font-medium">Net P&amp;L (Est.)</th>
                  <th className="px-2 py-2 font-medium">Daily Remaining</th>
                  <th className="px-2 py-2 font-medium">Max DD Remaining</th>
                  <th className="px-2 py-2 font-medium">Status</th>
                  <th className="px-3 py-2 font-medium text-right">Dashboard</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-soft)]">
                {accounts.map((acc) => {
                  const m = computeAccountMetrics(acc);
                  return (
                    <tr
                      key={acc.id}
                      className="hover:bg-[var(--subtle)]/60 transition-colors"
                    >
                      <td className="px-3 py-2.5">
                        <div className="font-medium text-[var(--text)]">
                          {acc.nickname}
                        </div>
                        <div className="text-[11px] text-[var(--muted)]">
                          {acc.firm_or_broker_name}
                        </div>
                      </td>
                      <td className="px-2 py-2.5 text-[var(--text-2)]">
                        <div>
                          {acc.account_type === "prop_firm"
                            ? "Prop Firm"
                            : "Personal Broker"}
                        </div>
                        <div className="text-[11px] text-[var(--muted)]">
                          {formatPhaseLabel(acc.phase)}
                        </div>
                      </td>
                      <td className="px-2 py-2.5 text-[var(--text)]">
                        <div>{formatCurrency(acc.size, acc.currency)}</div>
                        {acc.currency !== "USD" && (
                          <div className="text-[11px] text-[var(--muted)]">
                            {formatCurrency(
                              acc.size * acc.usd_conversion_rate,
                              "USD"
                            )}
                          </div>
                        )}
                      </td>
                      <td className="px-2 py-2.5">
                        <div
                          className={`font-semibold ${pnlTextClass(
                            m.closedPnlAmount
                          )}`}
                        >
                          {formatSignedCurrency(m.closedPnlAmount, acc.currency)}
                        </div>
                        {acc.currency !== "USD" && (
                          <div className="text-[11px] text-[var(--muted)]">
                            {formatSignedCurrency(m.closedPnlUsd, "USD")}
                          </div>
                        )}
                      </td>
                      <td className="px-2 py-2.5">
                        {m.dailyRemainingAmount !== null ? (
                          <div>
                            <span className="text-[var(--text)]">
                              {formatCurrency(
                                m.dailyRemainingAmount,
                                acc.currency
                              )}
                            </span>
                            {m.dailySeverity !== "normal" && !acc.is_breached && (
                              <div className="text-[11px] text-[var(--warn)] inline-flex items-center gap-1 ml-1">
                                <AlertTriangle className="w-3 h-3" />
                                <span>
                                  {Math.round(m.dailyLossUsedPct)}% used
                                </span>
                              </div>
                            )}
                          </div>
                        ) : (
                          <span className="text-[var(--muted)]">—</span>
                        )}
                      </td>
                      <td className="px-2 py-2.5">
                        {m.totalRemainingAmount !== null ? (
                          <div>
                            <span className="text-[var(--text)]">
                              {formatCurrency(
                                m.totalRemainingAmount,
                                acc.currency
                              )}
                            </span>
                            {m.totalSeverity !== "normal" && !acc.is_breached && (
                              <div className="text-[11px] text-[var(--warn)] inline-flex items-center gap-1 ml-1">
                                <AlertTriangle className="w-3 h-3" />
                                <span>
                                  {Math.round(m.totalDrawdownUsedPct)}% used
                                </span>
                              </div>
                            )}
                          </div>
                        ) : (
                          <span className="text-[var(--muted)]">—</span>
                        )}
                      </td>
                      <td className="px-2 py-2.5">
                        {acc.is_breached ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[4px] border border-[var(--warn-border)] bg-[var(--warn-bg)] text-[var(--warn)] font-medium">
                            <Lock className="w-3 h-3" />
                            <span>Breached</span>
                          </span>
                        ) : (
                          <span className="inline-flex px-2 py-0.5 rounded-[4px] border border-[var(--border)] bg-[var(--subtle)] text-[var(--text-2)]">
                            Active
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <Link
                          href={`/accounts/${acc.id}`}
                          className="px-2.5 py-1 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] font-medium hover:border-[var(--accent)]"
                        >
                          Open
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
