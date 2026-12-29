"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  Edit3,
  Lock,
  ShieldAlert,
  Trash2,
} from "lucide-react";
import { computeAccountMetrics } from "@/lib/accounts/estimates";
import {
  formatCurrency,
  formatPhaseLabel,
  formatSignedCurrency,
  pnlTextClass,
} from "@/lib/format";
import { formatDhakaDisplay } from "@/lib/time/dhaka";
import type { AccountWithEstimates } from "@/lib/types/database";
import { AccountForm } from "./account-form";

export function AccountDetailClient({
  initialAccount,
}: {
  initialAccount: AccountWithEstimates;
}) {
  const router = useRouter();
  const [account, setAccount] = useState<AccountWithEstimates>(initialAccount);
  const [editing, setEditing] = useState(false);
  const [showBreachModal, setShowBreachModal] = useState(false);
  const [password, setPassword] = useState("");
  const [breachError, setBreachError] = useState<string | null>(null);
  const [breaching, setBreaching] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  const metrics = computeAccountMetrics(account);

  const reloadAccount = async () => {
    const res = await fetch(`/api/accounts/${account.id}`);
    if (res.ok) {
      const json = await res.json();
      setAccount(json.account);
    }
    router.refresh();
  };

  const handleBreachSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBreachError(null);
    setBreaching(true);
    try {
      const res = await fetch(`/api/accounts/${account.id}/breach`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      const json = await res.json();
      if (!res.ok) {
        setBreachError(json.error || "Failed to mark account as breached");
        setBreaching(false);
        return;
      }
      setShowBreachModal(false);
      setPassword("");
      setBreaching(false);
      await reloadAccount();
    } catch {
      setBreachError("Network error. Please try again.");
      setBreaching(false);
    }
  };

  const handleDelete = async () => {
    setDeleteError(null);
    setDeleting(true);
    try {
      const res = await fetch(`/api/accounts/${account.id}`, {
        method: "DELETE",
      });
      const json = await res.json();
      if (!res.ok) {
        setDeleteError(json.error || "Unable to delete account");
        setDeleting(false);
        return;
      }
      router.push("/accounts");
      router.refresh();
    } catch {
      setDeleteError("Network error while deleting account.");
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="space-y-0.5">
          <Link
            href="/accounts"
            className="inline-flex items-center gap-1 text-xs text-[var(--muted)] hover:text-[var(--text)]"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Accounts</span>
          </Link>
          <div className="flex items-center gap-2">
            <h1 className="text-base font-semibold text-[var(--text)]">
              {account.nickname}
            </h1>
            {account.is_breached ? (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[4px] border border-[var(--warn-border)] bg-[var(--warn-bg)] text-[var(--warn)] text-xs font-medium">
                <Lock className="w-3 h-3" />
                <span>Breached (Permanent)</span>
              </span>
            ) : (
              <span className="px-2 py-0.5 rounded-[4px] border border-[var(--border)] bg-[var(--subtle)] text-[var(--text-2)] text-xs">
                Active
              </span>
            )}
          </div>
          <p className="text-xs text-[var(--muted)]">
            {account.firm_or_broker_name} ·{" "}
            {account.account_type === "prop_firm"
              ? `Prop Firm (${formatPhaseLabel(account.phase)})`
              : "Personal Broker"}{" "}
            · Max Risk/Trade {Number(account.max_risk_per_trade)}%
          </p>
        </div>

        <div className="flex items-center gap-2 text-xs">
          <Link
            href={`/analytics?account=${account.id}`}
            className="px-2.5 py-1.5 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] font-medium hover:border-[var(--accent)]"
          >
            Analytics
          </Link>
          <button
            type="button"
            onClick={() => setEditing((v) => !v)}
            className="px-2.5 py-1.5 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] font-medium inline-flex items-center gap-1"
          >
            <Edit3 className="w-3.5 h-3.5" />
            <span>{editing ? "Close Edit" : "Edit"}</span>
          </button>

          {!account.is_breached && (
            <button
              type="button"
              onClick={() => {
                setBreachError(null);
                setPassword("");
                setShowBreachModal(true);
              }}
              className="px-2.5 py-1.5 rounded-[4px] border border-[var(--warn-border)] bg-[var(--warn-bg)] text-[var(--warn)] font-medium inline-flex items-center gap-1"
            >
              <ShieldAlert className="w-3.5 h-3.5" />
              <span>Mark as Breached</span>
            </button>
          )}
        </div>
      </div>

      {/* Permanent Breach Banner */}
      {account.is_breached && account.breached_at && (
        <div className="border border-[var(--warn-border)] bg-[var(--warn-bg)] text-[var(--warn)] rounded-[6px] p-3 text-xs space-y-1">
          <div className="font-semibold flex items-center gap-1.5">
            <Lock className="w-4 h-4" />
            <span>Permanently Breached on {formatDhakaDisplay(account.breached_at)}</span>
          </div>
          <p className="opacity-90">
            This status cannot be reversed by any user or admin. Trades opened after the breach time are blocked; earlier trades and historical statistics remain intact.
          </p>
        </div>
      )}

      {/* 70% / 90% Limit Warnings */}
      {!account.is_breached && metrics.overallSeverity !== "normal" && (
        <div className="border border-[var(--warn-border)] bg-[var(--warn-bg)] text-[var(--warn)] rounded-[6px] p-3 text-xs flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <div className="font-semibold">
              {metrics.overallSeverity === "critical_90"
                ? "Critical Drawdown Warning (90%+ of limit)"
                : "Drawdown Warning (70%+ of limit)"}
            </div>
            <div className="tabular">
              {metrics.dailySeverity !== "normal" &&
                `Daily loss limit: ${metrics.dailyLossUsedPct.toFixed(1)}% used. `}
              {metrics.totalSeverity !== "normal" &&
                `Maximum drawdown: ${metrics.totalDrawdownUsedPct.toFixed(1)}% used. `}
              (Estimate based on logged closed trades)
            </div>
          </div>
        </div>
      )}

      {deleteError && (
        <div className="border border-[var(--warn-border)] bg-[var(--warn-bg)] text-[var(--warn)] rounded-[4px] p-2.5 text-xs">
          {deleteError}
        </div>
      )}

      {editing && (
        <div className="border border-[var(--border)] bg-[var(--surface)] rounded-[6px] p-4 space-y-3">
          <h2 className="text-xs font-semibold text-[var(--text)] border-b border-[var(--border-soft)] pb-2">
            Edit Account Settings
          </h2>
          <AccountForm
            initial={account}
            onSuccess={() => {
              setEditing(false);
              reloadAccount();
            }}
            onCancel={() => setEditing(false)}
          />
        </div>
      )}

      {/* Key Numbers Strip */}
      <div className="border border-[var(--border)] bg-[var(--surface)] rounded-[6px] grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-[var(--border)] text-xs tabular">
        <div className="p-3">
          <div className="text-[var(--muted)]">Estimated Balance</div>
          <div className="text-sm font-semibold text-[var(--text)] mt-0.5">
            {formatCurrency(metrics.balanceAmount, account.currency)}
          </div>
          <div className="text-[var(--muted)]">
            {formatCurrency(metrics.balanceUsd, "USD")} USD
          </div>
        </div>
        <div className="p-3">
          <div className="text-[var(--muted)]">Closed Net P&amp;L</div>
          <div
            className={`text-sm font-semibold mt-0.5 ${pnlTextClass(
              metrics.closedPnlAmount
            )}`}
          >
            {formatSignedCurrency(metrics.closedPnlAmount, account.currency)}
          </div>
          <div className="text-[var(--muted)]">
            {formatSignedCurrency(metrics.closedPnlUsd, "USD")} USD
          </div>
        </div>
        <div className="p-3">
          <div className="text-[var(--muted)]">Today&apos;s Closed P&amp;L</div>
          <div
            className={`text-sm font-semibold mt-0.5 ${pnlTextClass(
              metrics.todayClosedPnlAmount
            )}`}
          >
            {formatSignedCurrency(
              metrics.todayClosedPnlAmount,
              account.currency
            )}
          </div>
          <div className="text-[var(--muted)]">Estimate based on logged closed trades</div>
        </div>
        <div className="p-3">
          <div className="text-[var(--muted)]">Logged Trades</div>
          <div className="text-sm font-semibold text-[var(--text)] mt-0.5">
            {account.trade_count} total
          </div>
          <div className="text-[var(--muted)]">
            {account.open_trade_count} currently open
          </div>
        </div>
      </div>

      {/* Progress & Drawdown Meters */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs tabular">
        {/* Profit Target */}
        <div className="border border-[var(--border)] bg-[var(--surface)] rounded-[6px] p-3.5 space-y-2">
          <div className="flex items-center justify-between">
            <span className="font-medium text-[var(--text)]">Profit Target Progress</span>
            <span className="text-[var(--muted)]">
              {account.profit_target !== null ? `${account.profit_target}%` : "Not set"}
            </span>
          </div>
          {metrics.targetAmount !== null ? (
            <>
              <div className="text-sm font-semibold text-[var(--text)]">
                {metrics.targetProgressPct!.toFixed(1)}%
              </div>
              <div className="h-2 rounded-[2px] bg-[var(--subtle)] overflow-hidden">
                <div
                  className="h-full bg-[var(--accent)]"
                  style={{
                    width: `${Math.max(0, Math.min(100, metrics.targetProgressPct!))}%`,
                  }}
                />
              </div>
              <div className="text-[var(--muted)]">
                {formatSignedCurrency(metrics.closedPnlAmount, account.currency)} /{" "}
                {formatCurrency(metrics.targetAmount, account.currency)}
              </div>
            </>
          ) : (
            <p className="text-[var(--muted)]">No profit target configured.</p>
          )}
          <div className="text-[11px] text-[var(--muted)]">
            Estimate based on logged closed trades
          </div>
        </div>

        {/* Daily Drawdown Remaining */}
        <div className="border border-[var(--border)] bg-[var(--surface)] rounded-[6px] p-3.5 space-y-2">
          <div className="flex items-center justify-between">
            <span className="font-medium text-[var(--text)]">Daily Loss Remaining</span>
            <span className="text-[var(--muted)]">
              {account.daily_loss_limit !== null ? `${account.daily_loss_limit}%` : "Not set"}
            </span>
          </div>
          {metrics.dailyRemainingAmount !== null &&
          metrics.dailyLossLimitAmount !== null ? (
            <>
              <div className="flex items-baseline justify-between">
                <span className="text-sm font-semibold text-[var(--text)]">
                  {formatCurrency(metrics.dailyRemainingAmount, account.currency)}
                </span>
                {metrics.dailySeverity !== "normal" && (
                  <span className="text-[var(--warn)] font-medium">
                    {metrics.dailyLossUsedPct.toFixed(0)}% used
                  </span>
                )}
              </div>
              <div className="h-2 rounded-[2px] bg-[var(--subtle)] overflow-hidden">
                <div
                  className="h-full"
                  style={{
                    width: `${Math.min(100, metrics.dailyLossUsedPct)}%`,
                    backgroundColor:
                      metrics.dailySeverity === "normal"
                        ? "var(--accent)"
                        : "var(--warn)",
                  }}
                />
              </div>
              <div className="text-[var(--muted)]">
                Used today: {formatCurrency(metrics.dailyLossUsedAmount, account.currency)} /{" "}
                {formatCurrency(metrics.dailyLossLimitAmount, account.currency)}
              </div>
            </>
          ) : (
            <p className="text-[var(--muted)]">No daily loss limit configured.</p>
          )}
          <div className="text-[11px] text-[var(--muted)]">
            Estimate based on logged closed trades
          </div>
        </div>

        {/* Total Max Drawdown Remaining */}
        <div className="border border-[var(--border)] bg-[var(--surface)] rounded-[6px] p-3.5 space-y-2">
          <div className="flex items-center justify-between">
            <span className="font-medium text-[var(--text)]">Max Drawdown Remaining</span>
            <span className="text-[var(--muted)]">
              {account.max_drawdown !== null ? `${account.max_drawdown}%` : "Not set"}
            </span>
          </div>
          {metrics.totalRemainingAmount !== null &&
          metrics.maxDrawdownAmount !== null ? (
            <>
              <div className="flex items-baseline justify-between">
                <span className="text-sm font-semibold text-[var(--text)]">
                  {formatCurrency(metrics.totalRemainingAmount, account.currency)}
                </span>
                {metrics.totalSeverity !== "normal" && (
                  <span className="text-[var(--warn)] font-medium">
                    {metrics.totalDrawdownUsedPct.toFixed(0)}% used
                  </span>
                )}
              </div>
              <div className="h-2 rounded-[2px] bg-[var(--subtle)] overflow-hidden">
                <div
                  className="h-full"
                  style={{
                    width: `${Math.min(100, metrics.totalDrawdownUsedPct)}%`,
                    backgroundColor:
                      metrics.totalSeverity === "normal"
                        ? "var(--accent)"
                        : "var(--warn)",
                  }}
                />
              </div>
              <div className="text-[var(--muted)]">
                Used total: {formatCurrency(metrics.totalDrawdownUsedAmount, account.currency)} /{" "}
                {formatCurrency(metrics.maxDrawdownAmount, account.currency)}
              </div>
            </>
          ) : (
            <p className="text-[var(--muted)]">No max drawdown configured.</p>
          )}
          <div className="text-[11px] text-[var(--muted)]">
            Estimate based on logged closed trades
          </div>
        </div>
      </div>

      {/* Delete Guard Box */}
      <div className="border border-[var(--border)] bg-[var(--surface)] rounded-[6px] p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div>
          <div className="font-medium text-[var(--text)]">Delete Account</div>
          <div className="text-[var(--muted)]">
            {account.trade_count > 0
              ? "Accounts with logged trades cannot be deleted."
              : "This account has no trades and can be deleted."}
          </div>
        </div>
        <button
          type="button"
          onClick={handleDelete}
          disabled={deleting || account.trade_count > 0}
          className="px-3 py-1.5 rounded-[4px] border border-[var(--border)] bg-[var(--subtle)] text-[var(--text)] font-medium inline-flex items-center gap-1.5 disabled:opacity-45 disabled:cursor-not-allowed"
        >
          <Trash2 className="w-3.5 h-3.5" />
          <span>{deleting ? "Deleting..." : "Delete Account"}</span>
        </button>
      </div>

      {/* Mark as Breached Modal (Requires Password) */}
      {showBreachModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="w-full max-w-md border border-[var(--border)] bg-[var(--surface)] rounded-[6px] p-5 space-y-4 text-xs">
            <div className="flex items-start gap-2.5 text-[var(--warn)]">
              <ShieldAlert className="w-5 h-5 shrink-0 mt-0.5" />
              <div>
                <h2 className="text-sm font-semibold text-[var(--text)]">
                  Mark Account as Breached?
                </h2>
                <p className="text-[var(--text-2)] mt-1 leading-relaxed">
                  Warning: Marking <strong>{account.nickname}</strong> as breached is <strong>permanent</strong>. Neither you nor any admin can ever reverse it. Trades opened after the breach timestamp will be blocked.
                </p>
              </div>
            </div>

            {breachError && (
              <div className="p-2.5 rounded-[4px] border border-[var(--warn-border)] bg-[var(--warn-bg)] text-[var(--warn)]">
                {breachError}
              </div>
            )}

            <form onSubmit={handleBreachSubmit} className="space-y-3">
              <div>
                <label
                  htmlFor="breach-password"
                  className="block font-medium text-[var(--text-2)] mb-1"
                >
                  Re-enter your account password to confirm
                </label>
                <input
                  id="breach-password"
                  type="password"
                  required
                  autoFocus
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Your login password"
                  className="w-full px-3 py-2 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--border-soft)]">
                <button
                  type="button"
                  onClick={() => setShowBreachModal(false)}
                  className="px-3 py-1.5 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text-2)] font-medium"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={breaching}
                  className="px-3 py-1.5 rounded-[4px] border border-[var(--warn-border)] bg-[var(--warn-bg)] text-[var(--warn)] font-semibold disabled:opacity-60"
                >
                  {breaching ? "Confirming..." : "Confirm Permanent Breach"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
