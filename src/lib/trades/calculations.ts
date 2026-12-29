import type { TradeResult, TradeRuleCheck } from "@/lib/types/database";
import { TRADINGVIEW_SNAPSHOT_REGEX } from "@/lib/validation/trades";

export function computeRuleViolation(
  strategyVersionId: string | null | undefined,
  ruleChecks: TradeRuleCheck[]
): boolean {
  if (!strategyVersionId) return true;
  return ruleChecks.some((rule) => rule.required && !rule.checked);
}

export function computeMultiAccountR(
  totalNetPnlUsd: number,
  totalInitialRiskUsd: number
): number | null {
  if (!totalInitialRiskUsd || totalInitialRiskUsd <= 0) return null;
  return Number((totalNetPnlUsd / totalInitialRiskUsd).toFixed(4));
}

export function computeTradeResult(netR: number | null): TradeResult | null {
  if (netR === null || Number.isNaN(netR)) return null;
  if (netR > 0.1) return "win";
  if (netR < -0.1) return "loss";
  return "breakeven";
}

export function isEditableAtTime(
  lockAtIso: string | null | undefined,
  now: Date = new Date()
): boolean {
  if (!lockAtIso) return true;
  return now.getTime() < new Date(lockAtIso).getTime();
}

export function extractTradingViewId(url: string): string | null {
  const match = url.trim().match(TRADINGVIEW_SNAPSHOT_REGEX);
  return match ? match[2] : null;
}

export function getTradingViewImageUrl(url: string): string | null {
  const id = extractTradingViewId(url);
  if (!id) return null;
  return `https://s3.tradingview.com/snapshots/${id[0].toLowerCase()}/${id}.png`;
}

export function formatSignedR(r: number | null | undefined): string {
  if (r === null || r === undefined || Number.isNaN(Number(r))) return "—";
  const val = Number(r);
  if (val > 0) return `+${val.toFixed(2)}R`;
  if (val < 0) return `${val.toFixed(2)}R`;
  return "0.00R";
}

export function rTextClass(r: number | null | undefined): string {
  if (r === null || r === undefined) return "text-[var(--muted)]";
  const val = Number(r);
  if (val > 0.1) return "text-[var(--pos)]";
  if (val < -0.1) return "text-[var(--neg)]";
  return "text-[var(--muted)]";
}

/**
 * Formats a UTC ISO timestamp as a local Asia/Dhaka value for <input type="datetime-local"> (YYYY-MM-DDTHH:MM).
 */
export function toDhakaDateTimeInput(date: Date | string = new Date()): string {
  const d = typeof date === "string" ? new Date(date) : date;
  const shifted = new Date(d.getTime() + 6 * 60 * 60 * 1000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${shifted.getUTCFullYear()}-${pad(shifted.getUTCMonth() + 1)}-${pad(
    shifted.getUTCDate()
  )}T${pad(shifted.getUTCHours())}:${pad(shifted.getUTCMinutes())}`;
}

/**
 * Converts a YYYY-MM-DDTHH:MM Asia/Dhaka datetime-local string to a UTC ISO string.
 */
export function dhakaDateTimeInputToIso(localVal: string): string {
  const [datePart, timePart] = localVal.split("T");
  const [y, m, d] = datePart.split("-").map(Number);
  const [hh, mm, ss] = (timePart || "00:00").split(":").map((x) => Number(x || 0));
  const utcMs = Date.UTC(y, m - 1, d, hh, mm, ss) - 6 * 60 * 60 * 1000;
  return new Date(utcMs).toISOString();
}
