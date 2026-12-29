export const ASIA_DHAKA_TZ = "Asia/Dhaka";
const DHAKA_OFFSET_MS = 6 * 60 * 60 * 1000;

export interface DhakaParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  dateStr: string;
  isoWeekday: number; // 1 = Monday .. 7 = Sunday
}

/**
 * Converts any UTC instant to Asia/Dhaka (fixed UTC+6) calendar parts.
 */
export function toDhakaParts(date: Date = new Date()): DhakaParts {
  const shifted = new Date(date.getTime() + DHAKA_OFFSET_MS);
  const year = shifted.getUTCFullYear();
  const month = shifted.getUTCMonth() + 1;
  const day = shifted.getUTCDate();
  const hour = shifted.getUTCHours();
  const minute = shifted.getUTCMinutes();
  const second = shifted.getUTCSeconds();
  const jsDay = shifted.getUTCDay(); // 0 = Sun .. 6 = Sat
  const isoWeekday = jsDay === 0 ? 7 : jsDay;

  const pad = (n: number) => String(n).padStart(2, "0");
  const dateStr = `${year}-${pad(month)}-${pad(day)}`;

  return { year, month, day, hour, minute, second, dateStr, isoWeekday };
}

export function toDhakaDateString(date: Date = new Date()): string {
  return toDhakaParts(date).dateStr;
}

/**
 * Creates a UTC Date from a YYYY-MM-DD date string and HH:MM:SS in Asia/Dhaka (UTC+6).
 */
export function dhakaDateTimeToUtc(dateStr: string, timeStr = "00:00:00"): Date {
  const [y, m, d] = dateStr.split("-").map(Number);
  const [hh, mm, ss] = timeStr.split(":").map((v) => Number(v || 0));
  const utcMs = Date.UTC(y, m - 1, d, hh, mm, ss) - DHAKA_OFFSET_MS;
  return new Date(utcMs);
}

export function addDaysToDateStr(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
}

/**
 * Computes the server-enforced edit lock deadline for a trade open or close timestamp.
 * Rule: 23:59:59 on the opening/closing date (locked at 00:00:00 next day),
 * or 02:00:00 the next day if the event occurred at or after 23:00:00 Asia/Dhaka.
 */
export function computeTradeLockAt(ts: Date): Date {
  const parts = toDhakaParts(ts);
  const nextDay = addDaysToDateStr(parts.dateStr, 1);
  if (parts.hour >= 23) {
    return dhakaDateTimeToUtc(nextDay, "02:00:00");
  }
  return dhakaDateTimeToUtc(nextDay, "00:00:00");
}

/**
 * Returns the 3-hour feedback window (23:00 on D to 02:00 on D+1 Asia/Dhaka).
 */
export function getFeedbackWindowBounds(dhakaDateStr: string): {
  opensAt: Date;
  closesAt: Date;
} {
  const nextDay = addDaysToDateStr(dhakaDateStr, 1);
  return {
    opensAt: dhakaDateTimeToUtc(dhakaDateStr, "23:00:00"),
    closesAt: dhakaDateTimeToUtc(nextDay, "02:00:00"),
  };
}

/**
 * Formats remaining milliseconds as HH:MM:SS.
 */
export function formatCountdown(remainingMs: number): string {
  if (remainingMs <= 0) return "00:00:00";
  const totalSeconds = Math.floor(remainingMs / 1000);
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = totalSeconds % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(h)}:${pad(m)}:${pad(s)}`;
}

export function formatDhakaDisplay(date: Date | string): string {
  const d = typeof date === "string" ? new Date(date) : date;
  const p = toDhakaParts(d);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${p.dateStr} ${pad(p.hour)}:${pad(p.minute)}:${pad(p.second)} BST`;
}
