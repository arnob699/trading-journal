import { toDhakaParts } from "@/lib/time/dhaka";
import { getActiveSessionsAt, type MarketSession } from "@/lib/analytics/sessions";
import type {
  TradeDirection,
  TradeResult,
  TradeStatus,
} from "@/lib/types/database";

export interface PublicTraderProfile {
  id: string;
  username: string;
  display_name: string | null;
  registered_date_dhaka: string;
}

export interface PublicDisciplineFlag {
  id: string;
  flag_date: string;
  message: string;
}

export interface PublicMaskedTrade {
  id: string;
  asset: string;
  direction: TradeDirection;
  opened_at: string;
  opened_date_dhaka: string;
  entry_price: number;
  stop_loss: number | null;
  take_profit: number | null;
  has_defined_edge: boolean;
  is_rule_violation: boolean;
  risk_followed: boolean;
  status: TradeStatus;
  closed_at: string | null;
  closed_date_dhaka: string | null;
  exit_price: number | null;
  net_r: number | null;
  result: TradeResult | null;
  holding_minutes: number | null;
  // Explicitly masked fields are always represented as "*****" in UI; never sent in payload
}

export interface PublicSharedChart {
  id: string;
  trade_id: string;
  phase: "open" | "close";
  source_type: "tradingview_link" | "storage_image";
  tradingview_url: string | null;
  signed_url: string | null;
  reason: string | null;
  created_at: string;
}

export interface PublicSessionStat {
  key: string;
  label: string;
  totalTrades: number;
  wins: number;
  losses: number;
  winRatePct: number | null;
  tooSmallSample: boolean;
  netR: number;
}

export interface PublicDashboardSummary {
  closedCount: number;
  wins: number;
  losses: number;
  breakevens: number;
  winRatePct: number | null;
  tooSmallSample: boolean;
  netR: number;
  expectancyR: number;
  profitFactor: number | null;
  maxDrawdownR: number;
  edgeYesCount: number;
  edgeNoCount: number;
  riskFollowedCount: number;
  riskNotFollowedCount: number;
  ruleCompliantCount: number;
  ruleViolationCount: number;
  sessionStats: PublicSessionStat[];
  equityCurve: Array<{
    index: number;
    date: string;
    asset: string;
    tradeR: number;
    cumulativeR: number;
  }>;
}

export interface PublicCalendarDay {
  date: string;
  netR: number;
  closedTradeCount: number;
  color: "green" | "red" | "grey";
  disciplineFlag: PublicDisciplineFlag | null;
  trades: PublicMaskedTrade[];
}

export interface PublicTraderOverview {
  profile: PublicTraderProfile;
  discipline_flags: PublicDisciplineFlag[];
  trades: PublicMaskedTrade[];
  shared_charts: PublicSharedChart[];
  dashboard: PublicDashboardSummary;
}

export const MASKED_PLACEHOLDER = "*****";

/**
 * Whitelists ONLY Section 10 permitted public fields and strips any storage_path
 * after minting short-lived signed URLs for confirmed shared charts.
 */
export async function sanitizePublicTraderOverview(
  raw: Record<string, unknown>,
  signStoragePath: (storagePath: string) => Promise<string | null>
): Promise<PublicTraderOverview> {
  const rawProfile = (raw.profile ?? {}) as Record<string, unknown>;
  const profile: PublicTraderProfile = {
    id: String(rawProfile.id ?? ""),
    username: String(rawProfile.username ?? ""),
    display_name:
      typeof rawProfile.display_name === "string"
        ? rawProfile.display_name
        : null,
    registered_date_dhaka: String(rawProfile.registered_date_dhaka ?? ""),
  };

  const rawFlags = Array.isArray(raw.discipline_flags)
    ? raw.discipline_flags
    : [];
  const discipline_flags: PublicDisciplineFlag[] = rawFlags.map((f) => {
    const obj = f as Record<string, unknown>;
    return {
      id: String(obj.id ?? ""),
      flag_date: String(obj.flag_date ?? ""),
      message: String(obj.message ?? ""),
    };
  });

  const rawTrades = Array.isArray(raw.trades) ? raw.trades : [];
  const trades: PublicMaskedTrade[] = rawTrades.map((item) => {
    const t = item as Record<string, unknown>;
    const openedAt = String(t.opened_at ?? "");
    const closedAt = typeof t.closed_at === "string" ? t.closed_at : null;
    const holdingMinutes =
      closedAt && openedAt
        ? Math.max(
            0,
            (new Date(closedAt).getTime() - new Date(openedAt).getTime()) /
              60000
          )
        : null;

    return {
      id: String(t.id ?? ""),
      asset: String(t.asset ?? ""),
      direction: t.direction === "sell" ? "sell" : "buy",
      opened_at: openedAt,
      opened_date_dhaka: String(t.opened_date_dhaka ?? ""),
      entry_price: Number(t.entry_price ?? 0),
      stop_loss:
        t.stop_loss !== null && t.stop_loss !== undefined
          ? Number(t.stop_loss)
          : null,
      take_profit:
        t.take_profit !== null && t.take_profit !== undefined
          ? Number(t.take_profit)
          : null,
      has_defined_edge: Boolean(t.has_defined_edge),
      is_rule_violation: Boolean(t.is_rule_violation),
      risk_followed: Boolean(t.risk_followed),
      status:
        t.status === "closed"
          ? "closed"
          : t.status === "partially_closed"
          ? "partially_closed"
          : "open",
      closed_at: closedAt,
      closed_date_dhaka:
        typeof t.closed_date_dhaka === "string" ? t.closed_date_dhaka : null,
      exit_price:
        t.exit_price !== null && t.exit_price !== undefined
          ? Number(t.exit_price)
          : null,
      net_r:
        t.net_r !== null && t.net_r !== undefined ? Number(t.net_r) : null,
      result:
        t.result === "win" || t.result === "loss" || t.result === "breakeven"
          ? t.result
          : null,
      holding_minutes: holdingMinutes,
    };
  });

  const rawCharts = Array.isArray(raw.shared_charts) ? raw.shared_charts : [];
  const shared_charts: PublicSharedChart[] = [];

  for (const item of rawCharts) {
    const c = item as Record<string, unknown>;
    const sourceType =
      c.source_type === "storage_image" ? "storage_image" : "tradingview_link";
    let signedUrl: string | null = null;
    if (sourceType === "storage_image" && typeof c.storage_path === "string") {
      signedUrl = await signStoragePath(c.storage_path);
    }

    shared_charts.push({
      id: String(c.id ?? ""),
      trade_id: String(c.trade_id ?? ""),
      phase: c.phase === "close" ? "close" : "open",
      source_type: sourceType,
      tradingview_url:
        sourceType === "tradingview_link" && typeof c.tradingview_url === "string"
          ? c.tradingview_url
          : null,
      signed_url: signedUrl,
      reason: typeof c.reason === "string" ? c.reason : null,
      created_at: String(c.created_at ?? ""),
    });
  }

  return {
    profile,
    discipline_flags,
    trades,
    shared_charts,
    dashboard: computePublicDashboard(trades),
  };
}

export function computePublicDashboard(
  trades: PublicMaskedTrade[]
): PublicDashboardSummary {
  const closed = [...trades]
    .filter((t) => t.status === "closed" && t.closed_at !== null)
    .sort(
      (a, b) =>
        new Date(a.closed_at!).getTime() - new Date(b.closed_at!).getTime()
    );

  let wins = 0;
  let losses = 0;
  let breakevens = 0;
  let totalR = 0;
  let grossWinR = 0;
  let grossLossR = 0;
  let runningR = 0;
  let peakR = 0;
  let maxDrawdownR = 0;
  let edgeYesCount = 0;
  let edgeNoCount = 0;
  let riskFollowedCount = 0;
  let riskNotFollowedCount = 0;
  let ruleCompliantCount = 0;
  let ruleViolationCount = 0;

  const sessionGroups: Record<MarketSession | "off_session", PublicMaskedTrade[]> = {
    asia: [],
    london: [],
    new_york: [],
    off_session: [],
  };

  const equityCurve: PublicDashboardSummary["equityCurve"] = [];

  closed.forEach((t, idx) => {
    const r = Number(t.net_r ?? 0);
    totalR += r;
    runningR += r;
    if (runningR > peakR) peakR = runningR;
    const dd = runningR - peakR;
    if (dd < maxDrawdownR) maxDrawdownR = dd;

    equityCurve.push({
      index: idx + 1,
      date: t.closed_date_dhaka ?? t.opened_date_dhaka,
      asset: t.asset,
      tradeR: Number(r.toFixed(2)),
      cumulativeR: Number(runningR.toFixed(2)),
    });

    if (r > 0) grossWinR += r;
    if (r < 0) grossLossR += Math.abs(r);

    if (t.result === "win") wins += 1;
    else if (t.result === "loss") losses += 1;
    else breakevens += 1;

    if (t.has_defined_edge) edgeYesCount += 1;
    else edgeNoCount += 1;

    if (t.risk_followed) riskFollowedCount += 1;
    else riskNotFollowedCount += 1;

    if (t.is_rule_violation) ruleViolationCount += 1;
    else ruleCompliantCount += 1;

    const sessions = getActiveSessionsAt(new Date(t.opened_at));
    if (sessions.length === 0) {
      sessionGroups.off_session.push(t);
    } else {
      for (const s of sessions) {
        sessionGroups[s].push(t);
      }
    }
  });

  const makeSessionStat = (
    key: string,
    label: string,
    list: PublicMaskedTrade[]
  ): PublicSessionStat => {
    const w = list.filter((x) => x.result === "win").length;
    const l = list.filter((x) => x.result === "loss").length;
    const nr = list.reduce((sum, x) => sum + Number(x.net_r ?? 0), 0);
    return {
      key,
      label,
      totalTrades: list.length,
      wins: w,
      losses: l,
      winRatePct: w + l > 0 ? Number(((w / (w + l)) * 100).toFixed(1)) : null,
      tooSmallSample: list.length < 20,
      netR: Number(nr.toFixed(2)),
    };
  };

  const closedCount = closed.length;
  const decided = wins + losses;

  return {
    closedCount,
    wins,
    losses,
    breakevens,
    winRatePct: decided > 0 ? Number(((wins / decided) * 100).toFixed(1)) : null,
    tooSmallSample: closedCount < 20,
    netR: Number(totalR.toFixed(2)),
    expectancyR: closedCount > 0 ? Number((totalR / closedCount).toFixed(2)) : 0,
    profitFactor:
      grossLossR > 0
        ? Number((grossWinR / grossLossR).toFixed(2))
        : grossWinR > 0
        ? null
        : 0,
    maxDrawdownR: Number(maxDrawdownR.toFixed(2)),
    edgeYesCount,
    edgeNoCount,
    riskFollowedCount,
    riskNotFollowedCount,
    ruleCompliantCount,
    ruleViolationCount,
    sessionStats: [
      makeSessionStat("asia", "Asia (Tokyo)", sessionGroups.asia),
      makeSessionStat("london", "London (UK DST)", sessionGroups.london),
      makeSessionStat("new_york", "New York (NY DST)", sessionGroups.new_york),
      makeSessionStat("off_session", "Off-Session", sessionGroups.off_session),
    ],
    equityCurve,
  };
}

export function buildPublicCalendarMap(
  trades: PublicMaskedTrade[],
  flags: PublicDisciplineFlag[]
): Map<string, PublicCalendarDay> {
  const map = new Map<string, PublicCalendarDay>();

  const ensure = (date: string): PublicCalendarDay => {
    let day = map.get(date);
    if (!day) {
      day = {
        date,
        netR: 0,
        closedTradeCount: 0,
        color: "grey",
        disciplineFlag: null,
        trades: [],
      };
      map.set(date, day);
    }
    return day;
  };

  for (const t of trades) {
    if (t.status === "closed" && t.closed_date_dhaka) {
      const d = ensure(t.closed_date_dhaka);
      d.netR += Number(t.net_r ?? 0);
      d.closedTradeCount += 1;
      d.trades.push(t);
    } else if (t.opened_date_dhaka) {
      const d = ensure(t.opened_date_dhaka);
      d.trades.push(t);
    }
  }

  for (const fl of flags) {
    ensure(fl.flag_date).disciplineFlag = fl;
  }

  for (const day of map.values()) {
    day.netR = Number(day.netR.toFixed(2));
    if (day.closedTradeCount === 0) day.color = "grey";
    else if (day.netR > 0.0001) day.color = "green";
    else if (day.netR < -0.0001) day.color = "red";
    else day.color = "grey";
  }

  return map;
}

export function getPublicDhakaTodayStr(): string {
  return toDhakaParts(new Date()).dateStr;
}
