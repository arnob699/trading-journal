import {
  addDaysToDateStr,
  getFeedbackWindowBounds,
  toDhakaParts,
} from "@/lib/time/dhaka";

export interface ActiveFeedbackWindow {
  isOpen: boolean;
  activeDate: string; // YYYY-MM-DD of the trading day D whose window is open or upcoming
  opensAt: Date;
  closesAt: Date;
}

/**
 * Returns the active feedback window (if 23:00..01:59:59 Asia/Dhaka)
 * or the upcoming window for today (if 02:00..22:59:59 Asia/Dhaka).
 */
export function getActiveFeedbackWindow(
  now: Date = new Date()
): ActiveFeedbackWindow {
  const parts = toDhakaParts(now);

  if (parts.hour < 2) {
    // Between 00:00 and 01:59:59 -> yesterday's window is open
    const yesterday = addDaysToDateStr(parts.dateStr, -1);
    const { opensAt, closesAt } = getFeedbackWindowBounds(yesterday);
    return {
      isOpen: true,
      activeDate: yesterday,
      opensAt,
      closesAt,
    };
  }

  if (parts.hour >= 23) {
    // Between 23:00 and 23:59:59 -> today's window is open
    const { opensAt, closesAt } = getFeedbackWindowBounds(parts.dateStr);
    return {
      isOpen: true,
      activeDate: parts.dateStr,
      opensAt,
      closesAt,
    };
  }

  // Between 02:00 and 22:59:59 -> upcoming window opens at 23:00 today
  const { opensAt, closesAt } = getFeedbackWindowBounds(parts.dateStr);
  return {
    isOpen: false,
    activeDate: parts.dateStr,
    opensAt,
    closesAt,
  };
}

export function isFeedbackWindowOpenForDate(
  dateStr: string,
  now: Date = new Date()
): boolean {
  const { opensAt, closesAt } = getFeedbackWindowBounds(dateStr);
  return now.getTime() >= opensAt.getTime() && now.getTime() < closesAt.getTime();
}

export function isFeedbackRequiredForDate(
  dateStr: string,
  firstRequiredDate: string,
  tradesOpenedOnDate: number
): boolean {
  if (dateStr < firstRequiredDate) return false;
  const [y, m, d] = dateStr.split("-").map(Number);
  const utcDay = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0=Sun, 6=Sat
  const isWeekday = utcDay >= 1 && utcDay <= 5;
  return isWeekday || tradesOpenedOnDate > 0;
}
