"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Flag,
  Image as ImageIcon,
} from "lucide-react";
import { addDaysToDateStr, toDhakaDateString } from "@/lib/time/dhaka";
import {
  buildCalendarDayMap,
  getMonthGridCells,
  getWeekDates,
  type CalendarDayData,
} from "@/lib/calendar/aggregator";
import {
  formatSignedR,
  getTradingViewImageUrl,
  rTextClass,
} from "@/lib/trades/calculations";
import type {
  DailyFeedback,
  DisciplineFlag,
  TradeWithDetails,
} from "@/lib/types/database";

type CalendarView = "month" | "week" | "day";

const WEEKDAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const MONTH_NAMES = [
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

function cellClasses(dayData: CalendarDayData | undefined): string {
  if (!dayData || dayData.color === "grey") {
    return "bg-[var(--subtle)] border-[var(--border)] text-[var(--muted)]";
  }
  if (dayData.color === "green") {
    return "bg-[var(--pos-bg)] border-[var(--pos-border)] text-[var(--pos)]";
  }
  return "bg-[var(--neg-bg)] border-[var(--neg-border)] text-[var(--neg)]";
}

export function CalendarClient({
  trades,
  feedbackList,
  flags,
  initialDate,
}: {
  trades: TradeWithDetails[];
  feedbackList: DailyFeedback[];
  flags: DisciplineFlag[];
  initialDate?: string;
}) {
  const todayStr = toDhakaDateString(new Date());
  const startDate =
    initialDate && /^\d{4}-\d{2}-\d{2}$/.test(initialDate)
      ? initialDate
      : todayStr;

  const [view, setView] = useState<CalendarView>("month");
  const [selectedDate, setSelectedDate] = useState<string>(startDate);

  const dayMap = useMemo(
    () => buildCalendarDayMap(trades, feedbackList, flags),
    [trades, feedbackList, flags]
  );

  const [selYear, selMonth] = selectedDate.split("-").map(Number);

  const monthCells = useMemo(
    () => getMonthGridCells(selYear, selMonth),
    [selYear, selMonth]
  );

  const weekDates = useMemo(() => getWeekDates(selectedDate), [selectedDate]);

  const stepPeriod = (delta: number) => {
    if (view === "day") {
      setSelectedDate(addDaysToDateStr(selectedDate, delta));
      return;
    }
    if (view === "week") {
      setSelectedDate(addDaysToDateStr(selectedDate, delta * 7));
      return;
    }
    const dt = new Date(Date.UTC(selYear, selMonth - 1 + delta, 1));
    const pad = (n: number) => String(n).padStart(2, "0");
    setSelectedDate(`${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-01`);
  };

  const selectedDayData = dayMap.get(selectedDate);

  // Month summary totals
  const monthSummary = useMemo(() => {
    let netR = 0;
    let tradesCount = 0;
    let lots = 0;
    let flagCount = 0;
    for (const d of monthCells) {
      if (!d) continue;
      const entry = dayMap.get(d);
      if (!entry) continue;
      netR += entry.netR;
      tradesCount += entry.closedTradeCount;
      lots += entry.totalLots;
      if (entry.disciplineFlag) flagCount += 1;
    }
    return {
      netR: Number(netR.toFixed(2)),
      tradesCount,
      lots: Number(lots.toFixed(2)),
      flagCount,
    };
  }, [monthCells, dayMap]);

  // Unique trades for day drill-down (opened OR closed on selectedDate)
  const dayTrades = useMemo(() => {
    if (!selectedDayData) return [];
    const byId = new Map<string, { trade: TradeWithDetails; tags: string[] }>();
    for (const t of selectedDayData.closedTrades) {
      byId.set(t.id, { trade: t, tags: ["Closed"] });
    }
    for (const t of selectedDayData.openedTrades) {
      const existing = byId.get(t.id);
      if (existing) {
        existing.tags.push("Opened");
      } else {
        byId.set(t.id, { trade: t, tags: ["Opened"] });
      }
    }
    return Array.from(byId.values());
  }, [selectedDayData]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-base font-semibold text-[var(--text)]">
            Calendar &amp; History
          </h1>
          <p className="text-xs text-[var(--muted)]">
            Green = positive net R, Red = negative net R, Grey = breakeven or no closed trade. Discipline flags appear separately.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs tabular">
          <span className="px-2.5 py-1 rounded-[4px] border border-[var(--border)] bg-[var(--surface)]">
            Month R:{" "}
            <strong className={rTextClass(monthSummary.netR)}>
              {formatSignedR(monthSummary.netR)}
            </strong>
          </span>
          <span className="px-2.5 py-1 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text-2)]">
            {monthSummary.tradesCount} trades · {monthSummary.lots} lots
          </span>
        </div>
      </div>

      {/* Controls Bar */}
      <div className="border border-[var(--border)] bg-[var(--surface)] rounded-[6px] p-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => stepPeriod(-1)}
            className="p-1.5 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text-2)] hover:text-[var(--text)]"
            aria-label="Previous"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <span className="font-semibold text-[var(--text)] px-2 tabular min-w-[140px] text-center">
            {view === "month"
              ? `${MONTH_NAMES[selMonth - 1]} ${selYear}`
              : view === "week"
              ? `${weekDates[0]} → ${weekDates[6]}`
              : selectedDate}
          </span>
          <button
            type="button"
            onClick={() => stepPeriod(1)}
            className="p-1.5 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text-2)] hover:text-[var(--text)]"
            aria-label="Next"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setSelectedDate(todayStr)}
            className="px-2.5 py-1 rounded-[4px] border border-[var(--border)] bg-[var(--subtle)] text-[var(--text)] font-medium"
          >
            Today
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-1.5 text-[var(--muted)]">
            <span>Jump:</span>
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => {
                if (e.target.value) setSelectedDate(e.target.value);
              }}
              className="px-2 py-1 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] tabular"
            />
          </label>

          <div className="inline-flex rounded-[4px] border border-[var(--border)] bg-[var(--subtle)] p-0.5">
            {(["month", "week", "day"] as const).map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => setView(v)}
                className={`px-2.5 py-1 rounded-[3px] font-medium capitalize ${
                  view === v
                    ? "bg-[var(--surface)] text-[var(--text)] border border-[var(--border)]"
                    : "text-[var(--muted)]"
                }`}
              >
                {v}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Main Split: Calendar Grid + Day Drilldown */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 items-start">
        {/* Calendar Panel */}
        <div className="lg:col-span-2 border border-[var(--border)] bg-[var(--surface)] rounded-[6px] p-3 space-y-2 text-xs">
          {view !== "day" ? (
            <>
              <div className="grid grid-cols-7 gap-1.5 text-center font-medium text-[var(--muted)]">
                {WEEKDAY_NAMES.map((w) => (
                  <div key={w}>{w}</div>
                ))}
              </div>

              <div className="grid grid-cols-7 gap-1.5 tabular">
                {(view === "month" ? monthCells : weekDates).map((dateStr, idx) => {
                  if (!dateStr) {
                    return (
                      <div
                        key={`empty-${idx}`}
                        className="h-20 rounded-[4px] bg-[var(--subtle)]/40 border border-transparent"
                      />
                    );
                  }
                  const data = dayMap.get(dateStr);
                  const dayNum = Number(dateStr.split("-")[2]);
                  const isSelected = dateStr === selectedDate;
                  const netR = data?.netR ?? 0;
                  const count = data?.closedTradeCount ?? 0;
                  const lots = data?.totalLots ?? 0;

                  return (
                    <button
                      key={dateStr}
                      type="button"
                      onClick={() => setSelectedDate(dateStr)}
                      className={`h-20 rounded-[4px] border p-1.5 flex flex-col justify-between text-left transition-shadow ${cellClasses(
                        data
                      )} ${
                        isSelected
                          ? "ring-2 ring-[var(--accent)]"
                          : "hover:opacity-90"
                      }`}
                    >
                      <div className="flex items-center justify-between w-full">
                        <span className="font-medium text-[var(--text-2)]">
                          {dayNum}
                        </span>
                        <div className="flex items-center gap-1">
                          {data?.feedback && (
                            <span
                              className="w-1.5 h-1.5 rounded-full bg-[var(--accent)]"
                              title="Feedback submitted"
                            />
                          )}
                          {data?.disciplineFlag && (
                            <span
                              className="text-[var(--warn)]"
                              title={data.disciplineFlag.message}
                            >
                              <Flag className="w-3.5 h-3.5 fill-current" />
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="w-full">
                        <div className="font-semibold truncate">
                          {count > 0 ? formatSignedR(netR) : "0.00R"}
                        </div>
                        <div className="text-[11px] text-[var(--muted)] truncate">
                          {count > 0
                            ? `${count}t · ${lots}L`
                            : "No closed"}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-[var(--border-soft)] text-[11px] text-[var(--muted)]">
                <span className="inline-flex items-center gap-1.5">
                  <Flag className="w-3.5 h-3.5 text-[var(--warn)] fill-current" />
                  <span>Discipline flag (separate from losing red days)</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-[var(--accent)]" />
                  <span>Daily feedback logged</span>
                </span>
              </div>
            </>
          ) : (
            <div className="p-2 space-y-2">
              <div className="font-semibold text-[var(--text)]">
                Day View — {selectedDate}
              </div>
              <p className="text-[var(--muted)]">
                Inspecting all trades, screenshots, strategy checklists, and daily feedback for {selectedDate} in the detail panel.
              </p>
            </div>
          )}
        </div>

        {/* Day Drilldown Panel */}
        <aside className="border border-[var(--border)] bg-[var(--surface)] rounded-[6px] p-3.5 space-y-3 text-xs tabular">
          <div className="flex items-start justify-between gap-2 border-b border-[var(--border-soft)] pb-2.5">
            <div>
              <div className="font-semibold text-sm text-[var(--text)] flex items-center gap-1.5">
                <span>{selectedDate}</span>
                {selectedDayData?.disciplineFlag && (
                  <Flag className="w-3.5 h-3.5 text-[var(--warn)] fill-current" />
                )}
              </div>
              <div className="text-[11px] text-[var(--muted)] mt-0.5">
                {selectedDayData?.closedTradeCount ?? 0} closed trades ·{" "}
                {selectedDayData?.totalLots ?? 0} lots
              </div>
            </div>
            <span
              className={`text-sm font-semibold ${rTextClass(
                selectedDayData?.closedTradeCount ? selectedDayData.netR : null
              )}`}
            >
              {selectedDayData?.closedTradeCount
                ? formatSignedR(selectedDayData.netR)
                : "0.00R"}
            </span>
          </div>

          {/* Discipline Flag Box */}
          {selectedDayData?.disciplineFlag && (
            <div className="p-2.5 rounded-[4px] border border-[var(--warn-border)] bg-[var(--warn-bg)] text-[var(--warn)] flex items-center gap-2 font-medium">
              <Flag className="w-3.5 h-3.5 shrink-0 fill-current" />
              <span>{selectedDayData.disciplineFlag.message}</span>
            </div>
          )}

          {/* Day Feedback */}
          <div className="space-y-1.5 p-2.5 rounded-[4px] border border-[var(--border-soft)] bg-[var(--subtle)]">
            <div className="flex items-center justify-between">
              <span className="font-medium text-[var(--text)]">
                Daily Feedback
              </span>
              {selectedDate === todayStr && (
                <Link
                  href="/feedback"
                  className="text-[var(--accent)] hover:underline"
                >
                  Open window →
                </Link>
              )}
            </div>
            {selectedDayData?.feedback ? (
              selectedDayData.feedback.submission_type === "no_trade" ? (
                <div className="text-[var(--text-2)]">
                  <strong>No Trade Today</strong>
                  {selectedDayData.feedback.no_trade_note
                    ? ` — ${selectedDayData.feedback.no_trade_note}`
                    : ""}
                </div>
              ) : (
                <div className="space-y-1 text-[var(--text-2)]">
                  <div>
                    Plan: {selectedDayData.feedback.followed_plan ? "Yes" : "No"} · Risk:{" "}
                    {selectedDayData.feedback.followed_risk_management
                      ? "Yes"
                      : "No"}{" "}
                    · Mood: {selectedDayData.feedback.mood}/5
                  </div>
                  {selectedDayData.feedback.lesson && (
                    <div>
                      <span className="text-[var(--muted)]">Lesson: </span>
                      {selectedDayData.feedback.lesson}
                    </div>
                  )}
                  {selectedDayData.feedback.plan_for_tomorrow && (
                    <div>
                      <span className="text-[var(--muted)]">Plan: </span>
                      {selectedDayData.feedback.plan_for_tomorrow}
                    </div>
                  )}
                </div>
              )
            ) : (
              <div className="text-[var(--muted)]">
                No feedback logged for this date.
              </div>
            )}
          </div>

          {/* Day Trades + Checklists + Screenshots */}
          <div className="space-y-2">
            <div className="font-medium text-[var(--text-2)]">
              Trades ({dayTrades.length})
            </div>

            {dayTrades.length === 0 ? (
              <div className="p-3 rounded-[4px] border border-[var(--border-soft)] text-[var(--muted)] text-center">
                No trades opened or closed on {selectedDate}.
              </div>
            ) : (
              dayTrades.map(({ trade, tags }) => (
                <div
                  key={trade.id}
                  className="p-2.5 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <Link
                        href={`/trades/${trade.id}`}
                        className="font-semibold text-[var(--text)] hover:text-[var(--accent)] inline-flex items-center gap-1"
                      >
                        <span>
                          {trade.asset} {trade.direction.toUpperCase()}
                        </span>
                        <ExternalLink className="w-3 h-3" />
                      </Link>
                      <div className="text-[11px] text-[var(--muted)]">
                        {tags.join(" & ")} ·{" "}
                        {trade.strategy_version?.name ?? "No Strategy"}
                      </div>
                    </div>
                    <span
                      className={`font-semibold ${rTextClass(trade.net_r)}`}
                    >
                      {trade.status === "open"
                        ? "Open"
                        : formatSignedR(trade.net_r)}
                    </span>
                  </div>

                  {/* Strategy Checklists */}
                  {trade.rule_checks.length > 0 && (
                    <div className="space-y-0.5 pt-1 border-t border-[var(--border-soft)] text-[11px]">
                      {trade.rule_checks.map((r) => (
                        <div
                          key={r.rule_id}
                          className={
                            r.checked
                              ? "text-[var(--text-2)]"
                              : "text-[var(--muted)]"
                          }
                        >
                          {r.checked ? "✓" : "○"} {r.text}
                          {r.required ? " (Req)" : ""}
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Screenshots / Charts */}
                  {trade.charts.length > 0 && (
                    <div className="space-y-1.5 pt-1 border-t border-[var(--border-soft)]">
                      {trade.charts.map((c) => {
                        const tvImg =
                          c.source_type === "tradingview_link" && c.tradingview_url
                            ? getTradingViewImageUrl(c.tradingview_url)
                            : null;
                        const src =
                          c.source_type === "storage_image" ? c.signed_url : tvImg;
                        return (
                          <div key={c.id} className="space-y-1">
                            {src ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={src}
                                alt="Chart"
                                className="w-full h-24 object-cover rounded-[3px] border border-[var(--border)]"
                              />
                            ) : (
                              <div className="px-2 py-1 rounded-[3px] bg-[var(--subtle)] text-[11px] flex items-center gap-1 text-[var(--muted)]">
                                <ImageIcon className="w-3 h-3" />
                                <span>{c.phase} chart</span>
                              </div>
                            )}
                            {c.tradingview_url && (
                              <a
                                href={c.tradingview_url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-[11px] text-[var(--accent)] hover:underline inline-flex items-center gap-1"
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
                </div>
              ))
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
