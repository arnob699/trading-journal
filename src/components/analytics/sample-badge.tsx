import React from "react";
import { formatSignedCurrency, pnlTextClass } from "@/lib/format";
import { formatSignedR, rTextClass } from "@/lib/trades/calculations";
import type { GroupStats } from "@/lib/analytics/engine";

export function WinRateWithCount({
  winRatePct,
  totalTrades,
}: {
  winRatePct: number | null;
  totalTrades: number;
}) {
  if (winRatePct === null) {
    return (
      <span className="tabular text-[var(--muted)]">
        — (n={totalTrades})
        {totalTrades > 0 && totalTrades < 20 && (
          <span className="ml-1.5 px-1 py-0.5 rounded-[3px] border border-[var(--warn-border)] bg-[var(--warn-bg)] text-[var(--warn)] text-[11px]">
            Too small to judge
          </span>
        )}
      </span>
    );
  }

  return (
    <span className="tabular inline-flex flex-wrap items-center gap-1.5">
      <span className="font-medium text-[var(--text)]">
        {winRatePct.toFixed(1)}%
      </span>
      <span className="text-[var(--muted)]">(n={totalTrades})</span>
      {totalTrades < 20 && (
        <span className="px-1 py-0.5 rounded-[3px] border border-[var(--warn-border)] bg-[var(--warn-bg)] text-[var(--warn)] text-[11px]">
          Too small to judge
        </span>
      )}
    </span>
  );
}

export function GroupBreakdownTable({
  title,
  rows,
  currency = "USD",
}: {
  title: string;
  rows: GroupStats[];
  currency?: string;
}) {
  return (
    <div className="border border-[var(--border)] bg-[var(--surface)] rounded-[6px] overflow-hidden text-xs">
      <div className="px-3.5 py-2 bg-[var(--subtle)] border-b border-[var(--border-soft)] font-semibold text-[var(--text)]">
        {title}
      </div>
      {rows.length === 0 ? (
        <div className="p-4 text-center text-[var(--muted)]">
          No closed trades in this breakdown.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left tabular">
            <thead className="border-b border-[var(--border-soft)] text-[var(--muted)]">
              <tr>
                <th className="px-3 py-1.5 font-medium">Category</th>
                <th className="px-2 py-1.5 font-medium">Trades</th>
                <th className="px-2 py-1.5 font-medium">Win Rate</th>
                <th className="px-2 py-1.5 font-medium">Avg R</th>
                <th className="px-2 py-1.5 font-medium text-right">Net R</th>
                <th className="px-3 py-1.5 font-medium text-right">Net P&amp;L</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-soft)]">
              {rows.map((row) => (
                <tr key={row.key}>
                  <td className="px-3 py-2 font-medium text-[var(--text)]">
                    {row.label}
                  </td>
                  <td className="px-2 py-2 text-[var(--text-2)]">
                    {row.totalTrades}
                  </td>
                  <td className="px-2 py-2">
                    <WinRateWithCount
                      winRatePct={row.winRatePct}
                      totalTrades={row.totalTrades}
                    />
                  </td>
                  <td className={`px-2 py-2 ${rTextClass(row.avgR)}`}>
                    {row.totalTrades > 0 ? formatSignedR(row.avgR) : "—"}
                  </td>
                  <td
                    className={`px-2 py-2 text-right font-semibold ${rTextClass(
                      row.netR
                    )}`}
                  >
                    {row.totalTrades > 0 ? formatSignedR(row.netR) : "—"}
                  </td>
                  <td
                    className={`px-3 py-2 text-right ${pnlTextClass(
                      row.netMoney
                    )}`}
                  >
                    {row.totalTrades > 0
                      ? formatSignedCurrency(row.netMoney, currency)
                      : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
