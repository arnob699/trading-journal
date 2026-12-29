import { toDhakaParts } from "@/lib/time/dhaka";

export type MarketSession = "asia" | "london" | "new_york";

export const SESSION_LABELS: Record<MarketSession, string> = {
  asia: "Asia (Tokyo 09:00–18:00)",
  london: "London (08:00–17:00 UK)",
  new_york: "New York (08:00–17:00 NY)",
};

function getMinutesInTimeZone(date: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour12: false,
    hour: "2-digit",
    minute: "2-digit",
  }).formatToParts(date);

  const hourStr = parts.find((p) => p.type === "hour")?.value ?? "0";
  const minStr = parts.find((p) => p.type === "minute")?.value ?? "0";
  const hour = Number(hourStr) === 24 ? 0 : Number(hourStr);
  const minute = Number(minStr);
  return hour * 60 + minute;
}

/**
 * Determines which market sessions are open at a given UTC instant,
 * automatically accounting for DST in Europe/London and America/New_York.
 */
export function getActiveSessionsAt(date: Date): MarketSession[] {
  const sessions: MarketSession[] = [];

  // Asia: 09:00 - 18:00 Asia/Tokyo
  const tokyoMin = getMinutesInTimeZone(date, "Asia/Tokyo");
  if (tokyoMin >= 9 * 60 && tokyoMin < 18 * 60) {
    sessions.push("asia");
  }

  // London: 08:00 - 17:00 Europe/London (GMT in winter, BST in summer)
  const londonMin = getMinutesInTimeZone(date, "Europe/London");
  if (londonMin >= 8 * 60 && londonMin < 17 * 60) {
    sessions.push("london");
  }

  // New York: 08:00 - 17:00 America/New_York (EST in winter, EDT in summer)
  const nyMin = getMinutesInTimeZone(date, "America/New_York");
  if (nyMin >= 8 * 60 && nyMin < 17 * 60) {
    sessions.push("new_york");
  }

  return sessions;
}

export function matchesSession(
  openedAtIso: string,
  sessionFilter: MarketSession | "all"
): boolean {
  if (sessionFilter === "all") return true;
  const active = getActiveSessionsAt(new Date(openedAtIso));
  return active.includes(sessionFilter);
}

/**
 * Parses HH:MM (00:00..23:59) into minutes since midnight.
 */
export function parseTimeToMinutes(hhmm: string): number | null {
  const match = hhmm.trim().match(/^([01]?\d|2[0-3]):([0-5]\d)$/);
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

/**
 * Checks whether an opening timestamp falls inside a Dhaka time-of-day window,
 * supporting ranges crossing midnight (e.g. 22:00 to 02:00).
 */
export function matchesTimeOfDayRange(
  openedAtIso: string,
  fromHHMM: string,
  toHHMM: string
): boolean {
  const startMin = parseTimeToMinutes(fromHHMM);
  const endMin = parseTimeToMinutes(toHHMM);
  if (startMin === null && endMin === null) return true;

  const parts = toDhakaParts(new Date(openedAtIso));
  const currentMin = parts.hour * 60 + parts.minute;

  if (startMin !== null && endMin === null) {
    return currentMin >= startMin;
  }
  if (startMin === null && endMin !== null) {
    return currentMin <= endMin;
  }
  if (startMin !== null && endMin !== null) {
    if (startMin <= endMin) {
      return currentMin >= startMin && currentMin <= endMin;
    }
    // Range crosses midnight (e.g., 22:00 to 02:00)
    return currentMin >= startMin || currentMin <= endMin;
  }
  return true;
}
