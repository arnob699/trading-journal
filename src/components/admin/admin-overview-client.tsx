"use client";

import React, { useState } from "react";
import Link from "next/link";
import { Ban, CheckCircle2, ExternalLink, Shield } from "lucide-react";

interface AdminTraderRow {
  id: string;
  username: string;
  display_name: string | null;
  role: string;
  is_banned: boolean;
  ban_reason: string | null;
  registered_date_dhaka: string;
  account_count: number;
  breached_count: number;
  trade_count: number;
  flag_count: number;
}

export function AdminOverviewClient({
  initialTraders,
  currentAdminId,
}: {
  initialTraders: AdminTraderRow[];
  currentAdminId: string;
}) {
  const [traders, setTraders] = useState<AdminTraderRow[]>(initialTraders);
  const [modalTarget, setModalTarget] = useState<AdminTraderRow | null>(null);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const reload = async () => {
    const res = await fetch("/api/admin/traders");
    if (res.ok) {
      const json = await res.json();
      setTraders(json.traders ?? []);
    }
  };

  const handleBanSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!modalTarget) return;
    setError(null);
    setBusy(true);
    const action = modalTarget.is_banned ? "unban" : "ban";
    const res = await fetch(`/api/admin/traders/${modalTarget.id}/ban`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, reason }),
    });
    const json = await res.json();
    setBusy(false);
    if (!res.ok) {
      setError(json.error || "Failed to update ban state");
      return;
    }
    setModalTarget(null);
    setReason("");
    await reload();
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-base font-semibold text-[var(--text)] flex items-center gap-2">
            <Shield className="w-4 h-4 text-[var(--accent)]" />
            <span>Admin Console</span>
          </h1>
          <p className="text-xs text-[var(--muted)]">
            Full unmasked access. Every admin action is logged. Breached accounts remain permanently breached.
          </p>
        </div>

        <div className="flex items-center gap-2 text-xs">
          <Link
            href="/admin/moderation"
            className="px-3 py-1.5 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] font-medium"
          >
            Chats &amp; Reports
          </Link>
          <Link
            href="/admin/audit-logs"
            className="px-3 py-1.5 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] font-medium"
          >
            Audit Logs
          </Link>
        </div>
      </div>

      <div className="border border-[var(--border)] bg-[var(--surface)] rounded-[6px] overflow-hidden text-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left tabular">
            <thead className="bg-[var(--subtle)] text-[var(--muted)] border-b border-[var(--border-soft)]">
              <tr>
                <th className="px-3 py-2 font-medium">Trader</th>
                <th className="px-2 py-2 font-medium">Role</th>
                <th className="px-2 py-2 font-medium">Accounts</th>
                <th className="px-2 py-2 font-medium">Trades</th>
                <th className="px-2 py-2 font-medium">Flags</th>
                <th className="px-2 py-2 font-medium">Status</th>
                <th className="px-3 py-2 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-soft)]">
              {traders.map((t) => (
                <tr key={t.id}>
                  <td className="px-3 py-2.5">
                    <div className="font-medium text-[var(--text)]">
                      @{t.username}
                    </div>
                    <div className="text-[11px] text-[var(--muted)]">
                      Joined {t.registered_date_dhaka}
                    </div>
                  </td>
                  <td className="px-2 py-2.5 capitalize text-[var(--text-2)]">
                    {t.role}
                  </td>
                  <td className="px-2 py-2.5 text-[var(--text-2)]">
                    {t.account_count} ({t.breached_count} breached)
                  </td>
                  <td className="px-2 py-2.5 text-[var(--text)]">
                    {t.trade_count}
                  </td>
                  <td className="px-2 py-2.5 text-[var(--text)]">
                    {t.flag_count}
                  </td>
                  <td className="px-2 py-2.5">
                    {t.is_banned ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[4px] border border-[var(--warn-border)] bg-[var(--warn-bg)] text-[var(--warn)] font-medium">
                        <Ban className="w-3 h-3" />
                        <span>Banned</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[4px] border border-[var(--border)] bg-[var(--subtle)] text-[var(--text-2)]">
                        <CheckCircle2 className="w-3 h-3" />
                        <span>Active</span>
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2.5 text-right space-x-1.5 whitespace-nowrap">
                    <Link
                      href={`/admin/traders/${t.id}`}
                      className="px-2.5 py-1 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] font-medium inline-flex items-center gap-1"
                    >
                      <span>Inspect</span>
                      <ExternalLink className="w-3 h-3" />
                    </Link>
                    {t.id !== currentAdminId && (
                      <button
                        type="button"
                        onClick={() => {
                          setError(null);
                          setReason("");
                          setModalTarget(t);
                        }}
                        className="px-2.5 py-1 rounded-[4px] border border-[var(--warn-border)] bg-[var(--warn-bg)] text-[var(--warn)] font-medium"
                      >
                        {t.is_banned ? "Unban" : "Ban"}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {modalTarget && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleBanSubmit}
            className="w-full max-w-md border border-[var(--border)] bg-[var(--surface)] rounded-[6px] p-5 space-y-3 text-xs"
          >
            <h2 className="text-sm font-semibold text-[var(--text)]">
              {modalTarget.is_banned
                ? `Unban @${modalTarget.username}`
                : `Ban @${modalTarget.username}`}
            </h2>
            <p className="text-[var(--text-2)]">
              {modalTarget.is_banned
                ? "Unbanning restores login, trading, chat, and leaderboard access with all past records intact."
                : "Banning immediately signs the user out, blocks login/trading/chat, and hides them from other users and the leaderboard. No discipline flags are created during banned days."}
            </p>
            {error && (
              <div className="p-2 rounded-[4px] border border-[var(--warn-border)] bg-[var(--warn-bg)] text-[var(--warn)]">
                {error}
              </div>
            )}
            <div>
              <label className="block font-medium text-[var(--text-2)] mb-1">
                Reason (required &amp; logged)
              </label>
              <input
                type="text"
                required
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Enter audit reason..."
                className="w-full px-3 py-2 rounded-[4px] border border-[var(--border)] bg-[var(--surface)]"
              />
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setModalTarget(null)}
                className="px-3 py-1.5 rounded-[4px] border border-[var(--border)]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="px-3 py-1.5 rounded-[4px] bg-[var(--accent)] text-[var(--accent-fg)] font-medium"
              >
                {busy
                  ? "Saving..."
                  : modalTarget.is_banned
                  ? "Confirm Unban"
                  : "Confirm Ban"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
