"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Download,
  Edit3,
  ExternalLink,
  Flag,
  Lock,
  Trash2,
} from "lucide-react";
import { formatCurrency, formatSignedCurrency } from "@/lib/format";
import { formatDhakaDisplay } from "@/lib/time/dhaka";
import { formatSignedR, getTradingViewImageUrl, rTextClass } from "@/lib/trades/calculations";
import type {
  Account,
  DailyFeedback,
  DisciplineFlag,
  Profile,
  TradeWithDetails,
} from "@/lib/types/database";

export function AdminTraderDetailClient({
  targetProfile,
  initialAccounts,
  initialTrades,
  initialFeedback,
  initialFlags,
}: {
  targetProfile: Profile;
  initialAccounts: Account[];
  initialTrades: TradeWithDetails[];
  initialFeedback: DailyFeedback[];
  initialFlags: DisciplineFlag[];
}) {
  const [trades, setTrades] = useState<TradeWithDetails[]>(initialTrades);
  const [feedback, setFeedback] = useState<DailyFeedback[]>(initialFeedback);
  const [flags, setFlags] = useState<DisciplineFlag[]>(initialFlags);

  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");

  // Admin Edit Trade modal state
  const [editingTrade, setEditingTrade] = useState<TradeWithDetails | null>(null);
  const [editAsset, setEditAsset] = useState("");
  const [editEntry, setEditEntry] = useState("");
  const [editExit, setEditExit] = useState("");
  const [editReason, setEditReason] = useState("");
  const [editPnls, setEditPnls] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const reloadData = async () => {
    const res = await fetch(`/api/admin/traders/${targetProfile.id}`);
    if (res.ok) {
      const json = await res.json();
      setTrades(json.trades ?? []);
      setFeedback(json.feedback ?? []);
      setFlags(json.flags ?? []);
    }
  };

  const openEditModal = (t: TradeWithDetails) => {
    setError(null);
    setEditingTrade(t);
    setEditAsset(t.asset);
    setEditEntry(String(t.entry_price));
    setEditExit(t.exit_price !== null ? String(t.exit_price) : "");
    setEditReason("");
    const map: Record<string, string> = {};
    for (const ta of t.trade_accounts) {
      map[ta.id] = ta.net_pnl_amount !== null ? String(ta.net_pnl_amount) : "";
    }
    setEditPnls(map);
  };

  const submitAdminEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTrade) return;
    setError(null);
    setBusy(true);

    const pnlUpdates = editingTrade.trade_accounts
      .filter((ta) => editPnls[ta.id] !== "" && editPnls[ta.id] !== undefined)
      .map((ta) => ({
        trade_account_id: ta.id,
        net_pnl_amount: Number(editPnls[ta.id]),
      }));

    const res = await fetch("/api/admin/records", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        trade_id: editingTrade.id,
        reason: editReason,
        asset: editAsset,
        entry_price: Number(editEntry),
        exit_price: editExit.trim() ? Number(editExit) : null,
        net_pnl_by_ta: pnlUpdates.length > 0 ? pnlUpdates : undefined,
      }),
    });

    const json = await res.json();
    setBusy(false);
    if (!res.ok) {
      setError(json.error || "Admin edit failed");
      return;
    }

    setEditingTrade(null);
    await reloadData();
  };

  const deleteRecord = async (
    table: "trades" | "daily_feedback" | "discipline_flags",
    recordId: string
  ) => {
    const reason = window.prompt(
      `Enter mandatory audit reason to delete this ${table} record:`
    );
    if (!reason || !reason.trim()) return;

    const res = await fetch("/api/admin/records", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ table, record_id: recordId, reason: reason.trim() }),
    });
    if (res.ok) {
      await reloadData();
    }
  };

  const exportUrl = (format: "xlsx" | "csv" | "zip") => {
    const params = new URLSearchParams({ format });
    if (fromDate) params.set("from", fromDate);
    if (toDate) params.set("to", toDate);
    return `/api/admin/traders/${targetProfile.id}/export?${params.toString()}`;
  };

  return (
    <div className="space-y-4">
      <div>
        <Link
          href="/admin"
          className="inline-flex items-center gap-1 text-xs text-[var(--muted)] hover:text-[var(--text)]"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to Admin Console</span>
        </Link>
        <h1 className="text-base font-semibold text-[var(--text)] mt-1">
          Unmasked Trader Inspector — @{targetProfile.username}
        </h1>
        <p className="text-xs text-[var(--muted)] tabular">
          Registered {targetProfile.registered_date_dhaka} ·{" "}
          {targetProfile.is_banned ? `BANNED (${targetProfile.ban_reason})` : "Active"}
        </p>
      </div>

      {/* Exports Bar (XLSX, CSV, ZIP of screenshots filtered by date) */}
      <div className="border border-[var(--border)] bg-[var(--surface)] rounded-[6px] p-3.5 flex flex-wrap items-end justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-2 tabular">
          <div>
            <label className="block text-[11px] text-[var(--muted)] mb-1">
              From Date
            </label>
            <input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="px-2 py-1 rounded-[4px] border border-[var(--border)] bg-[var(--surface)]"
            />
          </div>
          <div>
            <label className="block text-[11px] text-[var(--muted)] mb-1">
              To Date
            </label>
            <input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="px-2 py-1 rounded-[4px] border border-[var(--border)] bg-[var(--surface)]"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(["xlsx", "csv", "zip"] as const).map((fmt) => (
            <a
              key={fmt}
              href={exportUrl(fmt)}
              className="px-3 py-1.5 rounded-[4px] border border-[var(--border)] bg-[var(--subtle)] text-[var(--text)] font-medium inline-flex items-center gap-1.5 hover:border-[var(--accent)]"
            >
              <Download className="w-3.5 h-3.5" />
              <span>
                {fmt === "zip" ? "Screenshots ZIP" : fmt.toUpperCase()}
              </span>
            </a>
          ))}
        </div>
      </div>

      {/* Unmasked Accounts (Breached accounts stay breached even for admin) */}
      <div className="border border-[var(--border)] bg-[var(--surface)] rounded-[6px] overflow-hidden text-xs tabular">
        <div className="px-3.5 py-2 bg-[var(--subtle)] border-b border-[var(--border-soft)] font-semibold">
          Accounts ({initialAccounts.length})
        </div>
        <div className="divide-y divide-[var(--border-soft)]">
          {initialAccounts.map((acc) => (
            <div key={acc.id} className="px-3.5 py-2 flex items-center justify-between">
              <div>
                <span className="font-medium text-[var(--text)]">{acc.nickname}</span>{" "}
                <span className="text-[var(--muted)]">
                  ({acc.firm_or_broker_name} · {formatCurrency(acc.size, acc.currency)})
                </span>
              </div>
              {acc.is_breached ? (
                <span className="inline-flex items-center gap-1 text-[var(--warn)] font-medium">
                  <Lock className="w-3 h-3" />
                  <span>Breached (Immutable even for Admin)</span>
                </span>
              ) : (
                <span className="text-[var(--text-2)]">Active</span>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Unmasked Trades + Admin Override Edit/Delete */}
      <div className="border border-[var(--border)] bg-[var(--surface)] rounded-[6px] overflow-hidden text-xs tabular">
        <div className="px-3.5 py-2 bg-[var(--subtle)] border-b border-[var(--border-soft)] font-semibold">
          Unmasked Trades ({trades.length})
        </div>
        <div className="divide-y divide-[var(--border-soft)]">
          {trades.map((t) => (
            <div key={t.id} className="p-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-semibold text-[var(--text)]">
                    {t.asset} {t.direction.toUpperCase()}
                  </span>{" "}
                  <span className="text-[var(--muted)]">
                    {formatDhakaDisplay(t.opened_at)} ·{" "}
                    {t.strategy_version?.name ?? "No Strategy"}
                  </span>
                  {t.edited_by_admin && (
                    <span className="ml-2 px-1.5 py-0.5 rounded-[3px] border border-[var(--accent-border)] bg-[var(--accent-tint)] text-[var(--accent)] font-medium">
                      Edited by Admin ({t.admin_edit_reason})
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <span className={`font-semibold ${rTextClass(t.net_r)}`}>
                    {t.status === "open" ? "Open" : formatSignedR(t.net_r)}
                  </span>
                  <button
                    type="button"
                    onClick={() => openEditModal(t)}
                    className="px-2 py-1 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] inline-flex items-center gap-1"
                  >
                    <Edit3 className="w-3 h-3" />
                    <span>Override Edit</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteRecord("trades", t.id)}
                    className="px-2 py-1 rounded-[4px] border border-[var(--border)] bg-[var(--subtle)] text-[var(--muted)]"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              </div>

              <div className="text-[var(--text-2)] flex flex-wrap gap-3">
                {t.trade_accounts.map((ta) => (
                  <span key={ta.id}>
                    {ta.account?.nickname}: {ta.lot_size}L · Risk{" "}
                    {formatCurrency(ta.initial_risk_amount, ta.account?.currency ?? "USD")} · P&amp;L{" "}
                    {ta.net_pnl_amount !== null
                      ? formatSignedCurrency(ta.net_pnl_amount, ta.account?.currency ?? "USD")
                      : "—"}
                  </span>
                ))}
              </div>

              {t.charts.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {t.charts.map((c) => {
                    const src =
                      c.source_type === "storage_image"
                        ? c.signed_url
                        : c.tradingview_url
                        ? getTradingViewImageUrl(c.tradingview_url)
                        : null;
                    return (
                      <div key={c.id} className="border border-[var(--border-soft)] p-1.5 rounded-[4px]">
                        {src && (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={src} alt="Chart" className="w-28 h-16 object-cover rounded-[2px]" />
                        )}
                        {c.tradingview_url && (
                          <a
                            href={c.tradingview_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-[11px] text-[var(--accent)] inline-flex items-center gap-1 mt-1"
                          >
                            <span>TV</span>
                            <ExternalLink className="w-2.5 h-2.5" />
                          </a>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Feedback & Discipline Flags */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs tabular">
        <div className="border border-[var(--border)] bg-[var(--surface)] rounded-[6px] overflow-hidden">
          <div className="px-3.5 py-2 bg-[var(--subtle)] border-b border-[var(--border-soft)] font-semibold">
            Daily Feedback ({feedback.length})
          </div>
          <div className="divide-y divide-[var(--border-soft)] max-h-80 overflow-y-auto">
            {feedback.map((fb) => (
              <div key={fb.id} className="p-2.5 flex items-start justify-between gap-2">
                <div>
                  <div className="font-medium">
                    {fb.feedback_date} ({fb.submission_type})
                  </div>
                  <div className="text-[var(--text-2)]">
                    {fb.no_trade_note || fb.lesson || fb.mistakes || "Logged"}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => deleteRecord("daily_feedback", fb.id)}
                  className="text-[var(--muted)] hover:text-[var(--text)]"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>

        <div className="border border-[var(--border)] bg-[var(--surface)] rounded-[6px] overflow-hidden">
          <div className="px-3.5 py-2 bg-[var(--subtle)] border-b border-[var(--border-soft)] font-semibold">
            Discipline Flags ({flags.length})
          </div>
          <div className="divide-y divide-[var(--border-soft)] max-h-80 overflow-y-auto">
            {flags.map((fl) => (
              <div key={fl.id} className="p-2.5 flex items-center justify-between gap-2 text-[var(--warn)]">
                <span className="inline-flex items-center gap-1.5">
                  <Flag className="w-3.5 h-3.5" />
                  <span>{fl.message}</span>
                </span>
                <button
                  type="button"
                  onClick={() => deleteRecord("discipline_flags", fl.id)}
                  className="text-[var(--muted)] hover:text-[var(--text)]"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Admin Edit Modal */}
      {editingTrade && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form
            onSubmit={submitAdminEdit}
            className="w-full max-w-md border border-[var(--border)] bg-[var(--surface)] rounded-[6px] p-5 space-y-3 text-xs tabular"
          >
            <h2 className="text-sm font-semibold text-[var(--text)]">
              Admin Override Edit — {editingTrade.asset}
            </h2>
            <p className="text-[var(--text-2)]">
              Overrides edit locks. Marks record as &quot;Edited by Admin&quot; and logs the change permanently.
            </p>
            {error && (
              <div className="p-2 rounded-[4px] border border-[var(--warn-border)] bg-[var(--warn-bg)] text-[var(--warn)]">
                {error}
              </div>
            )}
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="block text-[var(--muted)] mb-1">Asset</label>
                <input
                  type="text"
                  value={editAsset}
                  onChange={(e) => setEditAsset(e.target.value.toUpperCase())}
                  className="w-full px-2 py-1.5 rounded-[4px] border border-[var(--border)]"
                />
              </div>
              <div>
                <label className="block text-[var(--muted)] mb-1">Entry</label>
                <input
                  type="number"
                  step="any"
                  value={editEntry}
                  onChange={(e) => setEditEntry(e.target.value)}
                  className="w-full px-2 py-1.5 rounded-[4px] border border-[var(--border)]"
                />
              </div>
              <div>
                <label className="block text-[var(--muted)] mb-1">Exit</label>
                <input
                  type="number"
                  step="any"
                  value={editExit}
                  onChange={(e) => setEditExit(e.target.value)}
                  className="w-full px-2 py-1.5 rounded-[4px] border border-[var(--border)]"
                />
              </div>
            </div>
            {editingTrade.trade_accounts.map((ta) => (
              <div key={ta.id} className="flex items-center justify-between gap-2">
                <span>{ta.account?.nickname} Net P&amp;L</span>
                <input
                  type="number"
                  step="0.01"
                  value={editPnls[ta.id] ?? ""}
                  onChange={(e) =>
                    setEditPnls((prev) => ({ ...prev, [ta.id]: e.target.value }))
                  }
                  className="w-36 px-2 py-1 rounded-[4px] border border-[var(--border)] text-right"
                />
              </div>
            ))}
            <div>
              <label className="block font-medium text-[var(--text-2)] mb-1">
                Mandatory Audit Reason *
              </label>
              <input
                type="text"
                required
                value={editReason}
                onChange={(e) => setEditReason(e.target.value)}
                placeholder="Reason shown on Edited by Admin badge"
                className="w-full px-2.5 py-1.5 rounded-[4px] border border-[var(--border)]"
              />
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setEditingTrade(null)}
                className="px-3 py-1.5 rounded-[4px] border border-[var(--border)]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="px-3 py-1.5 rounded-[4px] bg-[var(--accent)] text-[var(--accent-fg)] font-medium"
              >
                {busy ? "Saving..." : "Apply Override"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
