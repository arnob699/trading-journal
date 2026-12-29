import { addDaysToDateStr } from "@/lib/time/dhaka";
import type {
  DailyFeedback,
  DisciplineFlag,
  TradeWithDetails,
} from "@/lib/types/database";

export type CalendarColor = "green" | "red" | "grey";

export interface CalendarDayData {
  date: string; // YYYY-MM-DD
  netR: number;
  closedTradeCount: number;
  totalLots: number;
  color: CalendarColor;
  disciplineFlag: DisciplineFlag | null;
  feedback: DailyFeedback | null;
  openedTrades: TradeWithDetails[];
  closedTrades: TradeWithDetails[];
}

export function getCalendarDayColor(
  netR: number,
  closedTradeCount: number
): CalendarColor {
  if (closedTradeCount === 0) return "grey";
  if (netR > 0.0001) return "green";
  if (netR < -0.0001) return "red";
  return "grey";
}

export function buildCalendarDayMap(
  trades: TradeWithDetails[],
  feedbackList: DailyFeedback[],
  flags: DisciplineFlag[]
): Map<string, CalendarDayData> {
  const map = new Map<string, CalendarDayData>();

  const ensure = (date: string): CalendarDayData => {
    let entry = map.get(date);
    if (!entry) {
      entry = {
        date,
        netR: 0,
        closedTradeCount: 0,
        totalLots: 0,
        color: "grey",
        disciplineFlag: null,
        feedback: null,
        openedTrades: [],
        closedTrades: [],
      };
      map.set(date, entry);
    }
    return entry;
  };

  for (const t of trades) {
    ensure(t.opened_date_dhaka).openedTrades.push(t);

    if (t.partial_closes.length > 0) {
      const seenDatesForTrade = new Set<string>();
      for (const pc of t.partial_closes) {
        const d = pc.closed_date_dhaka;
        const entry = ensure(d);
        const pcR =
          Number(t.total_initial_risk_usd) > 0
            ? Number(pc.net_pnl_usd) / Number(t.total_initial_risk_usd)
            : 0;
        entry.netR += pcR;
        entry.totalLots += Number(pc.lot_size);
        if (!seenDatesForTrade.has(d)) {
          seenDatesForTrade.add(d);
          entry.closedTradeCount += 1;
          entry.closedTrades.push(t);
        }
      }
    } else if (t.status === "closed" && t.closed_date_dhaka) {
      const entry = ensure(t.closed_date_dhaka);
      entry.netR += Number(t.net_r ?? 0);
      entry.closedTradeCount += 1;
      entry.totalLots += t.trade_accounts.reduce(
        (sum, ta) => sum + Number(ta.lot_size),
        0
      );
      entry.closedTrades.push(t);
    }
  }

  for (const fb of feedbackList) {
    ensure(fb.feedback_date).feedback = fb;
  }

  for (const fl of flags) {
    ensure(fl.flag_date).disciplineFlag = fl;
  }

  for (const entry of map.values()) {
    entry.netR = Number(entry.netR.toFixed(2));
    entry.totalLots = Number(entry.totalLots.toFixed(2));
    entry.color = getCalendarDayColor(entry.netR, entry.closedTradeCount);
  }

  return map;
}

/**
 * Generates Mon..Sun calendar cells for a given YYYY-MM month.
 * Leading/trailing null cells pad the grid to full Monday-Sunday weeks.
 */
export function getMonthGridCells(year: number, month: number): Array<string | null> {
  const pad = (n: number) => String(n).padStart(2, "0");
  const firstDate = new Date(Date.UTC(year, month - 1, 1));
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const jsDay = firstDate.getUTCDay(); // 0 = Sun..6 = Sat
  const mondayOffset = jsDay === 0 ? 6 : jsDay - 1;

  const cells: Array<string | null> = [];
  for (let i = 0; i < mondayOffset; i++) {
    cells.push(null);
  }
  for (let d = 1; d <= daysInMonth; d++) {
    cells.push(`${year}-${pad(month)}-${pad(d)}`);
  }
  while (cells.length % 7 !== 0) {
    cells.push(null);
  }
  return cells;
}

/**
 * Returns the 7 YYYY-MM-DD dates (Monday..Sunday) containing anchorDateStr.
 */
export function getWeekDates(anchorDateStr: string): string[] {
  const [y, m, d] = anchorDateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const jsDay = dt.getUTCDay();
  const mondayOffset = jsDay === 0 ? 6 : jsDay - 1;
  const mondayStr = addDaysToDateStr(anchorDateStr, -mondayOffset);

  return Array.from({ length: 7 }, (_, i) => addDaysToDateStr(mondayStr, i));
}
