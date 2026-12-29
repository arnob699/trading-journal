"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowDownUp,
  ExternalLink,
  Plus,
  Shield,
  X,
} from "lucide-react";
import { formatCurrency } from "@/lib/format";
import { formatDhakaDisplay } from "@/lib/time/dhaka";
import { formatSignedR, rTextClass } from "@/lib/trades/calculations";
import type { TradeStatus, TradeWithDetails } from "@/lib/types/database";
import { CountdownBadge } from "@/components/ui/countdown-badge";

type SortKey = "opened_at" | "asset" | "net_r" | "initial_risk";

export function TradesManager({
  initialTrades,
}: {
  initialTrades: TradeWithDetails[];
}) {
  const [statusFilter, setStatusFilter] = useState<"all" | TradeStatus>("all");
  const [sortKey, setSortKey] = useState<SortKey>("opened_at");
  const [sortAsc, setSortAsc] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(
    initialTrades[0]?.id ?? null
  );

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortAsc((v) => !v);
    } else {
      setSortKey(key);
      setSortAsc(false);
    }
  };

  const filtered = useMemo(() => {
    const base = initialTrades.filter((t) =>
      statusFilter === "all" ? true : t.status === statusFilter
    );
    return [...base].sort((a, b) => {
      let cmp = 0;
      if (sortKey === "opened_at") {
        cmp = new Date(a.opened_at).getTime() - new Date(b.opened_at).getTime();
      } else if (sortKey === "asset") {
        cmp = a.asset.localeCompare(b.asset);
      } else if (sortKey === "net_r") {
        cmp = Number(a.net_r ?? -9999) - Number(b.net_r ?? -9999);
      } else if (sortKey === "initial_risk") {
        cmp =
          Number(a.total_initial_risk_usd) - Number(b.total_initial_risk_usd);
      }
      return sortAsc ? cmp : -cmp;
    });
  }, [initialTrades, statusFilter, sortKey, sortAsc]);

  const selectedTrade =
    filtered.find((t) => t.id === selectedId) ?? filtered[0] ?? null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-base font-semibold text-[var(--text)]">Trades</h1>
          <p className="text-xs text-[var(--muted)]">
            Compact sortable log. Click any trade to inspect rules, charts, and edit locks.
          </p>
        </div>
        <Link
          href="/trades/new"
          className="px-3 py-1.5 rounded-[4px] bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-xs font-medium inline-flex items-center gap-1"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Add Trade</span>
        </Link>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="inline-flex rounded-[4px] border border-[var(--border)] bg-[var(--subtle)] p-0.5">
          {(
            [
              ["all", "All"],
              ["open", "Open"],
              ["partially_closed", "Partial"],
              ["closed", "Closed"],
            ] as const
          ).map(([val, label]) => (
            <button
              key={val}
              type="button"
              onClick={() => setStatusFilter(val)}
              className={`px-2.5 py-1 rounded-[3px] font-medium ${
                statusFilter === val
                  ? "bg-[var(--surface)] text-[var(--text)] border border-[var(--border)]"
                  : "text-[var(--muted)]"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <span className="text-[var(--muted)] tabular">
          {filtered.length} trade{filtered.length === 1 ? "" : "s"}
        </span>
      </div>

      {filtered.length === 0 ? (
        <div className="border border-[var(--border)] bg-[var(--surface)] rounded-[6px] p-8 text-center space-y-2">
          <div className="text-sm font-medium text-[var(--text)]">
            No trades match this filter
          </div>
          <p className="text-xs text-[var(--muted)]">
            Log an open or closed trade under a minute with autosaved drafts.
          </p>
          <Link
            href="/trades/new"
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-[4px] bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-medium"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Trade</span>
          </Link>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 items-start">
          {/* Compact Sortable Table */}
          <div className="lg:col-span-2 border border-[var(--border)] bg-[var(--surface)] rounded-[6px] overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs tabular">
                <thead className="bg-[var(--subtle)] text-[var(--muted)] border-b border-[var(--border-soft)]">
                  <tr>
                    <th className="px-3 py-2 font-medium">
                      <button
                        type="button"
                        onClick={() => toggleSort("opened_at")}
                        className="inline-flex items-center gap-1 hover:text-[var(--text)]"
                      >
                        <span>Opened</span>
                        <ArrowDownUp className="w-3 h-3" />
                      </button>
                    </th>
                    <th className="px-2 py-2 font-medium">
                      <button
                        type="button"
                        onClick={() => toggleSort("asset")}
                        className="inline-flex items-center gap-1 hover:text-[var(--text)]"
                      >
                        <span>Asset</span>
                        <ArrowDownUp className="w-3 h-3" />
                      </button>
                    </th>
                    <th className="px-2 py-2 font-medium">Strategy</th>
                    <th className="px-2 py-2 font-medium">
                      <button
                        type="button"
                        onClick={() => toggleSort("initial_risk")}
                        className="inline-flex items-center gap-1 hover:text-[var(--text)]"
                      >
                        <span>Risk</span>
                        <ArrowDownUp className="w-3 h-3" />
                      </button>
                    </th>
                    <th className="px-2 py-2 font-medium">Lock</th>
                    <th className="px-3 py-2 font-medium text-right">
                      <button
                        type="button"
                        onClick={() => toggleSort("net_r")}
                        className="inline-flex items-center gap-1 hover:text-[var(--text)]"
                      >
                        <span>Net R</span>
                        <ArrowDownUp className="w-3 h-3" />
                      </button>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-soft)]">
                  {filtered.map((t) => {
                    const isSelected = selectedTrade?.id === t.id;
                    return (
                      <tr
                        key={t.id}
                        onClick={() => setSelectedId(t.id)}
                        className={`cursor-pointer transition-colors ${
                          isSelected
                            ? "bg-[var(--accent-tint)]"
                            : "hover:bg-[var(--subtle)]/60"
                        }`}
                      >
                        <td className="px-3 py-2 text-[var(--text-2)] whitespace-nowrap">
                          {t.opened_date_dhaka}
                        </td>
                        <td className="px-2 py-2 whitespace-nowrap">
                          <span className="font-medium text-[var(--text)]">
                            {t.asset}
                          </span>{" "}
                          <span className="px-1 py-0.5 rounded-[3px] border border-[var(--border)] bg-[var(--subtle)] text-[11px] uppercase text-[var(--text-2)]">
                            {t.direction}
                          </span>
                        </td>
                        <td className="px-2 py-2">
                          <div className="text-[var(--text-2)] truncate max-w-[140px]">
                            {t.strategy_version?.name ?? "No Strategy"}
                          </div>
                          {t.is_rule_violation && (
                            <span className="text-[11px] text-[var(--warn)]">
                              Rule Violation
                            </span>
                          )}
                        </td>
                        <td className="px-2 py-2 text-[var(--text)]">
                          {formatCurrency(t.total_initial_risk_usd, "USD")}
                        </td>
                        <td className="px-2 py-2 whitespace-nowrap">
                          <CountdownBadge
                            lockAt={
                              t.status === "closed"
                                ? t.close_lock_at
                                : t.entry_lock_at
                            }
                          />
                        </td>
                        <td
                          className={`px-3 py-2 text-right font-semibold whitespace-nowrap ${rTextClass(
                            t.net_r
                          )}`}
                        >
                          {t.status === "open"
                            ? "Open"
                            : formatSignedR(t.net_r)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Trade Detail Side Panel */}
          {selectedTrade && (
            <aside className="border border-[var(--border)] bg-[var(--surface)] rounded-[6px] p-3.5 space-y-3 text-xs tabular">
              <div className="flex items-start justify-between gap-2 border-b border-[var(--border-soft)] pb-2.5">
                <div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-sm font-semibold text-[var(--text)]">
                      {selectedTrade.asset} {selectedTrade.direction.toUpperCase()}
                    </span>
                    <span className="px-1.5 py-0.5 rounded-[3px] border border-[var(--border)] bg-[var(--subtle)] text-[11px] capitalize">
                      {selectedTrade.status.replace("_", " ")}
                    </span>
                    {selectedTrade.edited_by_admin && (
                      <span
                        title={selectedTrade.admin_edit_reason ?? "Edited by Admin"}
                        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[3px] border border-[var(--accent-border)] bg-[var(--accent-tint)] text-[var(--accent)] text-[11px] font-medium"
                      >
                        <Shield className="w-3 h-3" />
                        <span>Edited by Admin</span>
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-[var(--muted)] mt-0.5">
                    Opened {formatDhakaDisplay(selectedTrade.opened_at)}
                  </div>
                </div>

                <div className="flex items-center gap-1.5">
                  <span
                    className={`text-sm font-semibold ${rTextClass(
                      selectedTrade.net_r
                    )}`}
                  >
                    {selectedTrade.status === "open"
                      ? "Open"
                      : formatSignedR(selectedTrade.net_r)}
                  </span>
                  <button
                    type="button"
                    onClick={() => setSelectedId(null)}
                    className="lg:hidden p-1 text-[var(--muted)]"
                    aria-label="Close panel"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="space-y-1">
                <div className="flex justify-between">
                  <span className="text-[var(--muted)]">Entry / Exit</span>
                  <span className="text-[var(--text)]">
                    {selectedTrade.entry_price} →{" "}
                    {selectedTrade.exit_price ?? "Open"}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[var(--muted)]">Strategy</span>
                  <span className="text-[var(--text)]">
                    {selectedTrade.strategy_version
                      ? `${selectedTrade.strategy_version.name} (v${selectedTrade.strategy_version.version_number})`
                      : "No Strategy"}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[var(--muted)]">Edge / Risk Followed</span>
                  <span className="text-[var(--text)]">
                    {selectedTrade.has_defined_edge ? "Edge: Yes" : "Edge: No"} ·{" "}
                    {selectedTrade.risk_followed ? "Risk: Yes" : "Risk: No"}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[var(--muted)]">Entry Lock</span>
                  <CountdownBadge lockAt={selectedTrade.entry_lock_at} />
                </div>
                {selectedTrade.closed_at && (
                  <div className="flex justify-between">
                    <span className="text-[var(--muted)]">Close Lock</span>
                    <CountdownBadge lockAt={selectedTrade.close_lock_at} />
                  </div>
                )}
              </div>

              {(selectedTrade.is_rule_violation ||
                selectedTrade.risk_limit_exceeded) && (
                <div className="p-2 rounded-[4px] border border-[var(--warn-border)] bg-[var(--warn-bg)] text-[var(--warn)] flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    {selectedTrade.is_rule_violation ? "Rule Violation" : ""}
                    {selectedTrade.is_rule_violation &&
                    selectedTrade.risk_limit_exceeded
                      ? " · "
                      : ""}
                    {selectedTrade.risk_limit_exceeded
                      ? "Account Risk Limit Exceeded"
                      : ""}
                  </span>
                </div>
              )}

              <div className="space-y-1 pt-2 border-t border-[var(--border-soft)]">
                <div className="font-medium text-[var(--text-2)]">
                  Accounts ({selectedTrade.trade_accounts.length})
                </div>
                {selectedTrade.trade_accounts.map((ta) => (
                  <div
                    key={ta.id}
                    className="flex items-center justify-between text-[11px]"
                  >
                    <span className="text-[var(--text)] truncate">
                      {ta.account?.nickname ?? "Account"} ({ta.lot_size}L)
                    </span>
                    <span className="text-[var(--muted)]">
                      Risk {Number(ta.risk_percent).toFixed(2)}%
                    </span>
                  </div>
                ))}
              </div>

              {selectedTrade.charts.length > 0 && (
                <div className="pt-2 border-t border-[var(--border-soft)] text-[11px] text-[var(--muted)]">
                  {selectedTrade.charts.length} attached chart
                  {selectedTrade.charts.length === 1 ? "" : "s"} (private)
                </div>
              )}

              <Link
                href={`/trades/${selectedTrade.id}`}
                className="w-full py-2 px-3 rounded-[4px] bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] font-medium inline-flex items-center justify-center gap-1.5"
              >
                <span>
                  {selectedTrade.status === "closed"
                    ? "View / Edit Details"
                    : "Close / Manage Trade"}
                </span>
                <ExternalLink className="w-3.5 h-3.5" />
              </Link>
            </aside>
          )}
        </div>
      )}
    </div>
  );
}
