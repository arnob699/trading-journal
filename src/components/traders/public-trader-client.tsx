"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Flag,
  Lock,
  ShieldCheck,
} from "lucide-react";
import { getMonthGridCells } from "@/lib/calendar/aggregator";
import { formatHoldingDuration } from "@/lib/analytics/engine";
import {
  getFeaturedAuthorBadges,
  getFrameBorderClass,
} from "@/lib/streaks/badges";
import {
  buildPublicCalendarMap,
  MASKED_PLACEHOLDER,
  type PublicMaskedTrade,
  type PublicTraderOverview,
} from "@/lib/privacy/public-trader";
import { toDhakaParts } from "@/lib/time/dhaka";
import {
  formatSignedR,
  getTradingViewImageUrl,
  rTextClass,
} from "@/lib/trades/calculations";
import { CumulativeRChart } from "@/components/analytics/cumulative-r-chart";
import { WinRateWithCount } from "@/components/analytics/sample-badge";

type ProfileTab = "dashboard" | "calendar" | "trades";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

export interface PublicBadgeInfo {
  active_frame_code?: string | null;
  feedback_current_streak?: number;
  login_current_streak?: number;
  badges?: Array<{
    badge_category: "login_streak" | "feedback_streak";
    threshold_days: number;
    badge_code: string;
  }>;
}

export function PublicTraderClient({
  overview,
  currentUserId,
  badgeInfo,
}: {
  overview: PublicTraderOverview;
  currentUserId?: string;
  badgeInfo?: PublicBadgeInfo | null;
}) {
  const featuredBadges = getFeaturedAuthorBadges(badgeInfo?.badges ?? []);
  const { profile, discipline_flags, trades, shared_charts, dashboard } =
    overview;
  const nowParts = toDhakaParts(new Date());

  const [tab, setTab] = useState<ProfileTab>("dashboard");
  const [selectedTradeId, setSelectedTradeId] = useState<string | null>(
    trades[0]?.id ?? null
  );
  const [calYear, setCalYear] = useState(nowParts.year);
  const [calMonth, setCalMonth] = useState(nowParts.month);
  const [selectedCalDate, setSelectedCalDate] = useState(nowParts.dateStr);

  const calendarMap = useMemo(
    () => buildPublicCalendarMap(trades, discipline_flags),
    [trades, discipline_flags]
  );

  const monthCells = useMemo(
    () => getMonthGridCells(calYear, calMonth),
    [calYear, calMonth]
  );

  const shiftMonth = (delta: number) => {
    const dt = new Date(Date.UTC(calYear, calMonth - 1 + delta, 1));
    setCalYear(dt.getUTCFullYear());
    setCalMonth(dt.getUTCMonth() + 1);
  };

  const selectedTrade: PublicMaskedTrade | null =
    trades.find((t) => t.id === selectedTradeId) ?? trades[0] ?? null;

  const chartsForTrade = (tradeId: string) =>
    shared_charts.filter((c) => c.trade_id === tradeId);

  const selectedDay = calendarMap.get(selectedCalDate);

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <Link
            href="/leaderboard"
            className="inline-flex items-center gap-1 text-xs text-[var(--muted)] hover:text-[var(--text)]"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Leaderboard</span>
          </Link>
          <div className="flex flex-wrap items-center gap-2 mt-1">
            <h1
              className={`text-base font-semibold text-[var(--text)] px-2 py-0.5 rounded-[4px] bg-[var(--subtle)] ${getFrameBorderClass(
                badgeInfo?.active_frame_code
              )}`}
            >
              @{profile.username}
            </h1>
            {featuredBadges.topDiscipline && (
              <span
                title={featuredBadges.topDiscipline.subtitle}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[4px] bg-[var(--accent)] text-[var(--accent-fg)] text-[11px] font-semibold"
              >
                <ShieldCheck className="w-3 h-3" />
                <span>{featuredBadges.topDiscipline.title}</span>
              </span>
            )}
            {featuredBadges.topLogin && (
              <span
                title={featuredBadges.topLogin.subtitle}
                className="px-2 py-0.5 rounded-[4px] border border-[var(--border)] bg-[var(--subtle)] text-[var(--text-2)] text-[11px]"
              >
                {featuredBadges.topLogin.title}
              </span>
            )}
            {profile.display_name && profile.display_name !== profile.username && (
              <span className="text-xs text-[var(--muted)]">
                ({profile.display_name})
              </span>
            )}
            <span className="px-2 py-0.5 rounded-[4px] border border-[var(--border)] bg-[var(--subtle)] text-[11px] text-[var(--text-2)]">
              Self-reported
            </span>
            {currentUserId && currentUserId !== profile.id && (
              <Link
                href={`/friends?user=${encodeURIComponent(profile.username)}`}
                className="px-2 py-0.5 rounded-[4px] border border-[var(--accent-border)] bg-[var(--accent-tint)] text-[var(--accent)] text-[11px] font-medium hover:opacity-90"
              >
                Friend / Message
              </Link>
            )}
          </div>
          <p className="text-xs text-[var(--muted)] tabular mt-0.5">
            Member since {profile.registered_date_dhaka} ·{" "}
            {discipline_flags.length} discipline flag
            {discipline_flags.length === 1 ? "" : "s"}
          </p>
        </div>

        {/* Tab Switcher */}
        <div className="inline-flex rounded-[4px] border border-[var(--border)] bg-[var(--subtle)] p-0.5 text-xs">
          {(
            [
              ["dashboard", "Overall Dashboard"],
              ["calendar", "Calendar"],
              ["trades", "Trade List"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`px-3 py-1.5 rounded-[3px] font-medium ${
                tab === id
                  ? "bg-[var(--surface)] text-[var(--text)] border border-[var(--border)]"
                  : "text-[var(--muted)]"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Masked Fields Privacy Notice */}
      <div className="border border-[var(--border)] bg-[var(--surface)] rounded-[6px] p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="text-[var(--text-2)] inline-flex items-center gap-1.5">
          <Lock className="w-3.5 h-3.5 text-[var(--muted)]" />
          <span>
            Account size/balance, firm/broker, nickname, lot size, risk, money P&amp;L, and strategy names are hidden as{" "}
            <strong className="text-[var(--text)]">{MASKED_PLACEHOLDER}</strong>. Private feedback, notes, and tags are never transmitted.
          </span>
        </span>
      </div>

      {tab === "dashboard" && (
        <div className="space-y-4">
          {/* KPI Strip */}
          <div className="border border-[var(--border)] bg-[var(--surface)] rounded-[6px] grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[var(--border)] text-xs tabular">
            <div className="p-3">
              <div className="text-[var(--muted)]">Net R</div>
              <div
                className={`text-sm font-semibold mt-0.5 ${rTextClass(
                  dashboard.netR
                )}`}
              >
                {dashboard.closedCount > 0
                  ? formatSignedR(dashboard.netR)
                  : "0.00R"}
              </div>
              <div className="text-[var(--muted)]">
                {dashboard.closedCount} closed ({dashboard.wins}W /{" "}
                {dashboard.losses}L)
              </div>
            </div>

            <div className="p-3">
              <div className="text-[var(--muted)]">Win Rate</div>
              <div className="mt-0.5">
                <WinRateWithCount
                  winRatePct={dashboard.winRatePct}
                  totalTrades={dashboard.closedCount}
                />
              </div>
              <div className="text-[var(--muted)] mt-0.5">
                PF:{" "}
                {dashboard.profitFactor === null
                  ? "∞"
                  : dashboard.profitFactor.toFixed(2)}
              </div>
            </div>

            <div className="p-3">
              <div className="text-[var(--muted)]">Expectancy / Max DD</div>
              <div className="text-sm font-semibold text-[var(--text)] mt-0.5">
                {formatSignedR(dashboard.expectancyR)} /{" "}
                <span className={rTextClass(dashboard.maxDrawdownR)}>
                  {dashboard.maxDrawdownR < 0
                    ? `${dashboard.maxDrawdownR.toFixed(2)}R`
                    : "0.00R"}
                </span>
              </div>
              <div className="text-[var(--muted)]">Self-reported R</div>
            </div>

            <div className="p-3">
              <div className="text-[var(--muted)]">Account &amp; Money</div>
              <div className="text-sm font-semibold text-[var(--muted)] mt-0.5">
                {MASKED_PLACEHOLDER}
              </div>
              <div className="text-[var(--muted)]">
                Broker / Lots / Strategy: {MASKED_PLACEHOLDER}
              </div>
            </div>
          </div>

          {/* Discipline / Edge / Risk Counts */}
          <div className="border border-[var(--border)] bg-[var(--surface)] rounded-[6px] grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-[var(--border)] text-xs tabular">
            <div className="p-3">
              <div className="text-[var(--muted)]">Defined Edge</div>
              <div className="font-semibold text-[var(--text)] mt-0.5">
                Yes: {dashboard.edgeYesCount} · No: {dashboard.edgeNoCount}
              </div>
            </div>
            <div className="p-3">
              <div className="text-[var(--muted)]">Risk Followed</div>
              <div className="font-semibold text-[var(--text)] mt-0.5">
                Yes: {dashboard.riskFollowedCount} · No:{" "}
                {dashboard.riskNotFollowedCount}
              </div>
            </div>
            <div className="p-3">
              <div className="text-[var(--muted)]">Rule Compliance</div>
              <div className="font-semibold text-[var(--text)] mt-0.5">
                Compliant: {dashboard.ruleCompliantCount} · Violations:{" "}
                {dashboard.ruleViolationCount}
              </div>
            </div>
          </div>

          <CumulativeRChart
            points={dashboard.equityCurve}
            title="Public Cumulative R Curve"
            maxDrawdownR={dashboard.maxDrawdownR}
          />

          {/* Session Statistics */}
          <div className="border border-[var(--border)] bg-[var(--surface)] rounded-[6px] overflow-hidden text-xs tabular">
            <div className="px-3.5 py-2 bg-[var(--subtle)] border-b border-[var(--border-soft)] font-semibold text-[var(--text)]">
              Session Statistics (DST-aware)
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead className="border-b border-[var(--border-soft)] text-[var(--muted)]">
                  <tr>
                    <th className="px-3 py-1.5 font-medium">Session</th>
                    <th className="px-2 py-1.5 font-medium">Trades</th>
                    <th className="px-2 py-1.5 font-medium">Win Rate</th>
                    <th className="px-3 py-1.5 font-medium text-right">Net R</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-soft)]">
                  {dashboard.sessionStats.map((s) => (
                    <tr key={s.key}>
                      <td className="px-3 py-2 font-medium text-[var(--text)]">
                        {s.label}
                      </td>
                      <td className="px-2 py-2 text-[var(--text-2)]">
                        {s.totalTrades}
                      </td>
                      <td className="px-2 py-2">
                        <WinRateWithCount
                          winRatePct={s.winRatePct}
                          totalTrades={s.totalTrades}
                        />
                      </td>
                      <td
                        className={`px-3 py-2 text-right font-semibold ${rTextClass(
                          s.netR
                        )}`}
                      >
                        {s.totalTrades > 0 ? formatSignedR(s.netR) : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {discipline_flags.length > 0 && (
            <div className="border border-[var(--warn-border)] bg-[var(--warn-bg)] rounded-[6px] p-3.5 text-xs space-y-1">
              <div className="font-semibold text-[var(--warn)] flex items-center gap-1.5">
                <Flag className="w-4 h-4" />
                <span>Discipline Flags ({discipline_flags.length})</span>
              </div>
              {discipline_flags.map((df) => (
                <div key={df.id} className="text-[var(--warn)] tabular">
                  • {df.message}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === "calendar" && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 items-start text-xs">
          <div className="lg:col-span-2 border border-[var(--border)] bg-[var(--surface)] rounded-[6px] p-3 space-y-2">
            <div className="flex items-center justify-between pb-1">
              <button
                type="button"
                onClick={() => shiftMonth(-1)}
                className="p-1 rounded-[4px] border border-[var(--border)]"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="font-semibold text-[var(--text)]">
                {MONTHS[calMonth - 1]} {calYear}
              </span>
              <button
                type="button"
                onClick={() => shiftMonth(1)}
                className="p-1 rounded-[4px] border border-[var(--border)]"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-7 gap-1 text-center text-[var(--muted)]">
              {WEEKDAYS.map((w) => (
                <div key={w}>{w}</div>
              ))}
            </div>

            <div className="grid grid-cols-7 gap-1 tabular">
              {monthCells.map((dateStr, idx) => {
                if (!dateStr) {
                  return (
                    <div
                      key={`pe-${idx}`}
                      className="h-16 rounded-[4px] bg-[var(--subtle)]/40"
                    />
                  );
                }
                const day = calendarMap.get(dateStr);
                const dayNum = Number(dateStr.split("-")[2]);
                const cls =
                  day?.color === "green"
                    ? "bg-[var(--pos-bg)] border-[var(--pos-border)] text-[var(--pos)]"
                    : day?.color === "red"
                    ? "bg-[var(--neg-bg)] border-[var(--neg-border)] text-[var(--neg)]"
                    : "bg-[var(--subtle)] border-[var(--border)] text-[var(--muted)]";
                return (
                  <button
                    key={dateStr}
                    type="button"
                    onClick={() => setSelectedCalDate(dateStr)}
                    className={`h-16 rounded-[4px] border p-1 flex flex-col justify-between text-left ${cls} ${
                      selectedCalDate === dateStr ? "ring-2 ring-[var(--accent)]" : ""
                    }`}
                  >
                    <div className="flex items-center justify-between w-full">
                      <span className="text-[var(--text-2)]">{dayNum}</span>
                      {day?.disciplineFlag && (
                        <Flag className="w-3 h-3 text-[var(--warn)] fill-current" />
                      )}
                    </div>
                    <div className="w-full">
                      <div className="font-semibold truncate">
                        {day?.closedTradeCount ? formatSignedR(day.netR) : "0.00R"}
                      </div>
                      <div className="text-[11px] text-[var(--muted)] truncate">
                        {day?.closedTradeCount ? `${day.closedTradeCount}t · ${MASKED_PLACEHOLDER}` : "—"}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <aside className="border border-[var(--border)] bg-[var(--surface)] rounded-[6px] p-3.5 space-y-2.5 tabular">
            <div className="flex items-center justify-between border-b border-[var(--border-soft)] pb-2">
              <span className="font-semibold text-[var(--text)]">
                {selectedCalDate}
              </span>
              <span
                className={`font-semibold ${rTextClass(
                  selectedDay?.closedTradeCount ? selectedDay.netR : null
                )}`}
              >
                {selectedDay?.closedTradeCount
                  ? formatSignedR(selectedDay.netR)
                  : "0.00R"}
              </span>
            </div>

            {selectedDay?.disciplineFlag && (
              <div className="p-2 rounded-[4px] border border-[var(--warn-border)] bg-[var(--warn-bg)] text-[var(--warn)]">
                {selectedDay.disciplineFlag.message}
              </div>
            )}

            <div className="space-y-1.5">
              {(selectedDay?.trades ?? []).length === 0 ? (
                <div className="text-[var(--muted)]">No trades on this date.</div>
              ) : (
                selectedDay!.trades.map((t) => (
                  <div
                    key={t.id}
                    className="p-2 rounded-[4px] border border-[var(--border-soft)] bg-[var(--subtle)] space-y-1"
                  >
                    <div className="flex justify-between font-medium">
                      <span className="text-[var(--text)]">
                        {t.asset} {t.direction.toUpperCase()}
                      </span>
                      <span className={rTextClass(t.net_r)}>
                        {t.status === "closed" ? formatSignedR(t.net_r) : "Open"}
                      </span>
                    </div>
                    <div className="text-[11px] text-[var(--muted)]">
                      Strategy: {MASKED_PLACEHOLDER} · Lots: {MASKED_PLACEHOLDER}
                    </div>
                  </div>
                ))
              )}
            </div>
          </aside>
        </div>
      )}

      {tab === "trades" && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 items-start text-xs">
          <div className="lg:col-span-2 border border-[var(--border)] bg-[var(--surface)] rounded-[6px] overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left tabular">
                <thead className="bg-[var(--subtle)] text-[var(--muted)] border-b border-[var(--border-soft)]">
                  <tr>
                    <th className="px-3 py-2 font-medium">Opened</th>
                    <th className="px-2 py-2 font-medium">Asset</th>
                    <th className="px-2 py-2 font-medium">Strategy</th>
                    <th className="px-2 py-2 font-medium">Lots / Money</th>
                    <th className="px-2 py-2 font-medium">Flags</th>
                    <th className="px-3 py-2 font-medium text-right">Net R</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-soft)]">
                  {trades.length === 0 ? (
                    <tr>
                      <td
                        colSpan={6}
                        className="px-3 py-6 text-center text-[var(--muted)]"
                      >
                        No public trades logged yet.
                      </td>
                    </tr>
                  ) : (
                    trades.map((t) => (
                      <tr
                        key={t.id}
                        onClick={() => setSelectedTradeId(t.id)}
                        className={`cursor-pointer ${
                          selectedTrade?.id === t.id
                            ? "bg-[var(--accent-tint)]"
                            : "hover:bg-[var(--subtle)]/60"
                        }`}
                      >
                        <td className="px-3 py-2 text-[var(--text-2)]">
                          {t.opened_date_dhaka}
                        </td>
                        <td className="px-2 py-2 font-medium text-[var(--text)]">
                          {t.asset} {t.direction.toUpperCase()}
                        </td>
                        <td className="px-2 py-2 text-[var(--muted)]">
                          {MASKED_PLACEHOLDER}
                        </td>
                        <td className="px-2 py-2 text-[var(--muted)]">
                          {MASKED_PLACEHOLDER}
                        </td>
                        <td className="px-2 py-2 text-[11px] text-[var(--text-2)]">
                          {t.has_defined_edge ? "Edge" : "NoEdge"} ·{" "}
                          {t.risk_followed ? "RiskOK" : "RiskNo"} ·{" "}
                          {t.is_rule_violation ? "Violation" : "RulesOK"}
                        </td>
                        <td
                          className={`px-3 py-2 text-right font-semibold ${rTextClass(
                            t.net_r
                          )}`}
                        >
                          {t.status === "open"
                            ? "Open"
                            : formatSignedR(t.net_r)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {selectedTrade && (
            <aside className="border border-[var(--border)] bg-[var(--surface)] rounded-[6px] p-3.5 space-y-2.5 tabular">
              <div className="flex items-center justify-between border-b border-[var(--border-soft)] pb-2">
                <span className="font-semibold text-sm text-[var(--text)]">
                  {selectedTrade.asset} {selectedTrade.direction.toUpperCase()}
                </span>
                <span className={`font-semibold ${rTextClass(selectedTrade.net_r)}`}>
                  {selectedTrade.status === "open"
                    ? "Open"
                    : formatSignedR(selectedTrade.net_r)}
                </span>
              </div>

              <div className="space-y-1">
                <div className="flex justify-between">
                  <span className="text-[var(--muted)]">Entry / Exit</span>
                  <span>
                    {selectedTrade.entry_price} →{" "}
                    {selectedTrade.exit_price ?? "Open"}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[var(--muted)]">SL / TP</span>
                  <span>
                    {selectedTrade.stop_loss ?? "—"} /{" "}
                    {selectedTrade.take_profit ?? "—"}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[var(--muted)]">Holding Time</span>
                  <span>
                    {formatHoldingDuration(selectedTrade.holding_minutes)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[var(--muted)]">Lots / Risk / P&amp;L</span>
                  <span className="text-[var(--muted)]">{MASKED_PLACEHOLDER}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[var(--muted)]">Broker / Strategy</span>
                  <span className="text-[var(--muted)]">{MASKED_PLACEHOLDER}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[var(--muted)]">Edge / Risk / Rule</span>
                  <span>
                    {selectedTrade.has_defined_edge ? "Yes" : "No"} /{" "}
                    {selectedTrade.risk_followed ? "Yes" : "No"} /{" "}
                    {selectedTrade.is_rule_violation ? "Violation" : "Followed"}
                  </span>
                </div>
              </div>

              {chartsForTrade(selectedTrade.id).length > 0 && (
                <div className="pt-2 border-t border-[var(--border-soft)] space-y-2">
                  <div className="font-medium text-[var(--text)]">
                    Shared Screenshots
                  </div>
                  {chartsForTrade(selectedTrade.id).map((c) => {
                    const src =
                      c.source_type === "storage_image"
                        ? c.signed_url
                        : c.tradingview_url
                        ? getTradingViewImageUrl(c.tradingview_url)
                        : null;
                    return (
                      <div key={c.id} className="space-y-1">
                        {src && (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={src}
                            alt="Shared trade chart"
                            className="w-full h-28 object-cover rounded-[3px] border border-[var(--border)]"
                          />
                        )}
                        {c.tradingview_url && (
                          <a
                            href={c.tradingview_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-[var(--accent)] hover:underline inline-flex items-center gap-1"
                          >
                            <span>Open TradingView</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                        {c.reason && (
                          <div className="text-[11px] text-[var(--text-2)]">
                            {c.reason}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </aside>
          )}
        </div>
      )}
    </div>
  );
}
