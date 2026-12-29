"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowDown, ArrowUp, Flag, Minus, Search } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import {
  getDefaultPeriodKey,
  LEADERBOARD_MIN_TRADES,
  type LeaderboardEntry,
  type LeaderboardPeriodType,
} from "@/lib/leaderboard/periods";
import { toDhakaParts } from "@/lib/time/dhaka";
import { formatSignedR, rTextClass } from "@/lib/trades/calculations";
import { WinRateWithCount } from "@/components/analytics/sample-badge";

const MONTH_OPTIONS = [
  ["01", "January"],
  ["02", "February"],
  ["03", "March"],
  ["04", "April"],
  ["05", "May"],
  ["06", "June"],
  ["07", "July"],
  ["08", "August"],
  ["09", "September"],
  ["10", "October"],
  ["11", "November"],
  ["12", "December"],
];

export function LeaderboardClient({
  initialRows,
  initialPeriodType,
  initialPeriodKey,
  currentUserId,
}: {
  initialRows: LeaderboardEntry[];
  initialPeriodType: LeaderboardPeriodType;
  initialPeriodKey: string;
  currentUserId: string;
}) {
  const nowParts = toDhakaParts(new Date());
  const currentYear = nowParts.year;
  const yearOptions = [currentYear, currentYear - 1, currentYear - 2];

  const [periodType, setPeriodType] =
    useState<LeaderboardPeriodType>(initialPeriodType);
  const [periodKey, setPeriodKey] = useState<string>(initialPeriodKey);
  const [rows, setRows] = useState<LeaderboardEntry[]>(initialRows);
  const [loading, setLoading] = useState(false);

  // Month & year selector values for monthly/yearly
  const [selYear, setSelYear] = useState<string>(() => {
    const m = initialPeriodKey.match(/^(\d{4})/);
    return m ? m[1] : String(currentYear);
  });
  const [selMonth, setSelMonth] = useState<string>(() => {
    const m = initialPeriodKey.match(/^\d{4}-(\d{2})$/);
    return m ? m[1] : String(nowParts.month).padStart(2, "0");
  });

  // Trader username search
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<
    Array<{ id: string; username: string; display_name: string | null }>
  >([]);

  const fetchBoard = useCallback(
    async (pType: LeaderboardPeriodType, pKey: string) => {
      setLoading(true);
      try {
        const res = await fetch(
          `/api/leaderboard?period=${pType}&key=${encodeURIComponent(pKey)}`
        );
        if (res.ok) {
          const json = await res.json();
          setRows(json.rows ?? []);
        }
      } finally {
        setLoading(false);
      }
    },
    []
  );

  const switchPeriodType = (nextType: LeaderboardPeriodType) => {
    let nextKey = getDefaultPeriodKey(nextType);
    if (nextType === "monthly") {
      nextKey = `${selYear}-${selMonth}`;
    } else if (nextType === "yearly") {
      nextKey = selYear;
    }
    setPeriodType(nextType);
    setPeriodKey(nextKey);
    fetchBoard(nextType, nextKey);
  };

  const handleMonthYearChange = (nextYear: string, nextMonth: string) => {
    setSelYear(nextYear);
    setSelMonth(nextMonth);
    const nextKey =
      periodType === "monthly" ? `${nextYear}-${nextMonth}` : nextYear;
    setPeriodKey(nextKey);
    fetchBoard(periodType, nextKey);
  };

  // Real-time subscription on leaderboard_snapshots
  useEffect(() => {
    const supabase = createClient();
    const channel = supabase
      .channel("leaderboard-realtime")
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "leaderboard_snapshots",
        },
        () => {
          fetchBoard(periodType, periodKey);
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [periodType, periodKey, fetchBoard]);

  // Trader username lookup
  useEffect(() => {
    const q = searchQuery.trim();
    if (!q) {
      setSearchResults([]);
      return;
    }
    const timer = setTimeout(async () => {
      const res = await fetch(`/api/traders?q=${encodeURIComponent(q)}`);
      if (res.ok) {
        const json = await res.json();
        setSearchResults(json.traders ?? []);
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  const rankedRows = rows.filter((r) => r.is_ranked);
  const unrankedRows = rows.filter((r) => !r.is_ranked);

  const renderMove = (row: LeaderboardEntry) => {
    if (!row.is_ranked) return <span className="text-[var(--muted)]">—</span>;
    if (row.rank_delta === null) {
      return (
        <span className="text-[11px] text-[var(--accent)] font-medium">NEW</span>
      );
    }
    if (row.rank_delta > 0) {
      return (
        <span className="inline-flex items-center gap-0.5 text-[var(--pos)] font-medium">
          <ArrowUp className="w-3 h-3" />
          <span>{row.rank_delta}</span>
        </span>
      );
    }
    if (row.rank_delta < 0) {
      return (
        <span className="inline-flex items-center gap-0.5 text-[var(--neg)] font-medium">
          <ArrowDown className="w-3 h-3" />
          <span>{Math.abs(row.rank_delta)}</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center text-[var(--muted)]">
        <Minus className="w-3 h-3" />
      </span>
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-base font-semibold text-[var(--text)]">
              Leaderboard
            </h1>
            <span className="px-2 py-0.5 rounded-[4px] border border-[var(--border)] bg-[var(--subtle)] text-[11px] font-medium text-[var(--text-2)]">
              Self-reported
            </span>
            <span className="px-2 py-0.5 rounded-[4px] border border-[var(--accent-border)] bg-[var(--accent-tint)] text-[11px] font-medium text-[var(--accent)]">
              Live
            </span>
          </div>
          <p className="text-xs text-[var(--muted)] mt-0.5">
            Ranked by Net R. Copied ideas across multiple accounts count once. Minimum closed trades:{" "}
            {LEADERBOARD_MIN_TRADES[periodType]} ({periodType}).
          </p>
        </div>

        {/* Trader Username Search */}
        <div className="relative w-full sm:w-64 text-xs">
          <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-[4px] border border-[var(--border)] bg-[var(--surface)]">
            <Search className="w-3.5 h-3.5 text-[var(--muted)] shrink-0" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Find trader @username..."
              className="w-full bg-transparent text-[var(--text)] focus:outline-none"
            />
          </div>
          {searchResults.length > 0 && (
            <div className="absolute right-0 mt-1 w-full border border-[var(--border)] bg-[var(--surface)] rounded-[4px] z-30 divide-y divide-[var(--border-soft)] shadow-sm">
              {searchResults.map((tr) => (
                <Link
                  key={tr.id}
                  href={`/traders/${tr.username}`}
                  className="block px-3 py-2 hover:bg-[var(--subtle)] text-[var(--text)]"
                >
                  <span className="font-medium">@{tr.username}</span>
                  {tr.display_name && tr.display_name !== tr.username && (
                    <span className="text-[var(--muted)] ml-1.5">
                      ({tr.display_name})
                    </span>
                  )}
                </Link>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Period Tabs & Month/Year Selectors */}
      <div className="border border-[var(--border)] bg-[var(--surface)] rounded-[6px] p-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="inline-flex rounded-[4px] border border-[var(--border)] bg-[var(--subtle)] p-0.5">
          {(["weekly", "monthly", "yearly", "overall"] as const).map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => switchPeriodType(p)}
              className={`px-3 py-1.5 rounded-[3px] font-medium capitalize ${
                periodType === p
                  ? "bg-[var(--surface)] text-[var(--text)] border border-[var(--border)]"
                  : "text-[var(--muted)]"
              }`}
            >
              {p}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2 tabular">
          {periodType === "weekly" && (
            <input
              type="week"
              value={periodKey}
              onChange={(e) => {
                if (e.target.value) {
                  setPeriodKey(e.target.value);
                  fetchBoard("weekly", e.target.value);
                }
              }}
              className="px-2 py-1 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
            />
          )}

          {periodType === "monthly" && (
            <>
              <select
                value={selMonth}
                onChange={(e) => handleMonthYearChange(selYear, e.target.value)}
                className="px-2 py-1 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
              >
                {MONTH_OPTIONS.map(([val, label]) => (
                  <option key={val} value={val}>
                    {label}
                  </option>
                ))}
              </select>
              <select
                value={selYear}
                onChange={(e) => handleMonthYearChange(e.target.value, selMonth)}
                className="px-2 py-1 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
              >
                {yearOptions.map((y) => (
                  <option key={y} value={String(y)}>
                    {y}
                  </option>
                ))}
              </select>
            </>
          )}

          {periodType === "yearly" && (
            <select
              value={selYear}
              onChange={(e) => handleMonthYearChange(e.target.value, selMonth)}
              className="px-2 py-1 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
            >
              {yearOptions.map((y) => (
                <option key={y} value={String(y)}>
                  {y}
                </option>
              ))}
            </select>
          )}

          {loading && <span className="text-[var(--muted)]">Updating...</span>}
        </div>
      </div>

      {/* Ranked Leaderboard Table */}
      <div className="border border-[var(--border)] bg-[var(--surface)] rounded-[6px] overflow-hidden text-xs">
        <div className="px-3.5 py-2 bg-[var(--subtle)] border-b border-[var(--border-soft)] flex items-center justify-between">
          <span className="font-semibold text-[var(--text)]">
            Ranked Traders ({rankedRows.length})
          </span>
          <span className="text-[11px] text-[var(--muted)]">
            Results are self-reported · {periodKey}
          </span>
        </div>

        {rankedRows.length === 0 ? (
          <div className="p-6 text-center text-[var(--muted)]">
            No traders meet the {LEADERBOARD_MIN_TRADES[periodType]}-trade minimum for this period yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left tabular">
              <thead className="border-b border-[var(--border-soft)] text-[var(--muted)]">
                <tr>
                  <th className="px-3 py-2 font-medium">Rank</th>
                  <th className="px-2 py-2 font-medium">Move</th>
                  <th className="px-2 py-2 font-medium">Trader</th>
                  <th className="px-2 py-2 font-medium text-right">Net R</th>
                  <th className="px-2 py-2 font-medium">Trades</th>
                  <th className="px-2 py-2 font-medium">Win Rate</th>
                  <th className="px-3 py-2 font-medium text-right">Flags</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-soft)]">
                {rankedRows.map((row) => (
                  <tr
                    key={row.user_id}
                    className={
                      row.user_id === currentUserId
                        ? "bg-[var(--accent-tint)]/50"
                        : "hover:bg-[var(--subtle)]/50"
                    }
                  >
                    <td className="px-3 py-2 font-semibold text-[var(--text)]">
                      #{row.live_rank}
                    </td>
                    <td className="px-2 py-2">{renderMove(row)}</td>
                    <td className="px-2 py-2">
                      <Link
                        href={`/traders/${row.username}`}
                        className="font-medium text-[var(--text)] hover:text-[var(--accent)] hover:underline"
                      >
                        @{row.username}
                      </Link>
                      {row.user_id === currentUserId && (
                        <span className="ml-1.5 text-[11px] text-[var(--accent)]">
                          (You)
                        </span>
                      )}
                    </td>
                    <td
                      className={`px-2 py-2 text-right font-semibold ${rTextClass(
                        Number(row.net_r)
                      )}`}
                    >
                      {formatSignedR(Number(row.net_r))}
                    </td>
                    <td className="px-2 py-2 text-[var(--text-2)]">
                      {row.trade_count}
                    </td>
                    <td className="px-2 py-2">
                      <WinRateWithCount
                        winRatePct={
                          row.win_rate_pct !== null
                            ? Number(row.win_rate_pct)
                            : null
                        }
                        totalTrades={Number(row.trade_count)}
                      />
                    </td>
                    <td className="px-3 py-2 text-right">
                      {Number(row.discipline_flags_count) > 0 ? (
                        <span className="inline-flex items-center gap-1 text-[var(--warn)] font-medium">
                          <Flag className="w-3 h-3 fill-current" />
                          <span>{row.discipline_flags_count}</span>
                        </span>
                      ) : (
                        <span className="text-[var(--muted)]">0</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Unranked Traders */}
      {unrankedRows.length > 0 && (
        <div className="border border-[var(--border)] bg-[var(--surface)] rounded-[6px] overflow-hidden text-xs">
          <div className="px-3.5 py-2 bg-[var(--subtle)] border-b border-[var(--border-soft)] flex items-center justify-between">
            <span className="font-semibold text-[var(--text)]">
              Unranked ({unrankedRows.length})
            </span>
            <span className="text-[11px] text-[var(--muted)]">
              Below {LEADERBOARD_MIN_TRADES[periodType]} closed trades · Self-reported
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left tabular">
              <tbody className="divide-y divide-[var(--border-soft)]">
                {unrankedRows.map((row) => (
                  <tr key={row.user_id}>
                    <td className="px-3 py-2 text-[var(--muted)]">Unranked</td>
                    <td className="px-2 py-2">
                      <Link
                        href={`/traders/${row.username}`}
                        className="font-medium text-[var(--text)] hover:text-[var(--accent)] hover:underline"
                      >
                        @{row.username}
                      </Link>
                    </td>
                    <td
                      className={`px-2 py-2 text-right font-semibold ${rTextClass(
                        Number(row.net_r)
                      )}`}
                    >
                      {formatSignedR(Number(row.net_r))}
                    </td>
                    <td className="px-2 py-2 text-[var(--muted)]">
                      {row.trade_count} / {row.min_required} trades
                    </td>
                    <td className="px-2 py-2">
                      <WinRateWithCount
                        winRatePct={
                          row.win_rate_pct !== null
                            ? Number(row.win_rate_pct)
                            : null
                        }
                        totalTrades={Number(row.trade_count)}
                      />
                    </td>
                    <td className="px-3 py-2 text-right text-[var(--muted)]">
                      {row.discipline_flags_count} flags
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
