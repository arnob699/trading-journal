import { toDhakaParts } from "@/lib/time/dhaka";

export type LeaderboardPeriodType = "weekly" | "monthly" | "yearly" | "overall";

export interface LeaderboardEntry {
  user_id: string;
  username: string;
  display_name: string | null;
  net_r: number;
  trade_count: number;
  wins: number;
  losses: number;
  win_rate_pct: number | null;
  discipline_flags_count: number;
  min_required: number;
  is_ranked: boolean;
  live_rank: number | null;
  previous_rank: number | null;
  rank_delta: number | null;
}

export const LEADERBOARD_MIN_TRADES: Record<LeaderboardPeriodType, number> = {
  weekly: 3,
  monthly: 10,
  yearly: 30,
  overall: 30,
};

/**
 * Computes ISO week key YYYY-Www in Asia/Dhaka.
 */
export function getIsoWeekKey(date: Date = new Date()): string {
  const parts = toDhakaParts(date);
  const utc = new Date(Date.UTC(parts.year, parts.month - 1, parts.day));
  const dayNum = utc.getUTCDay() || 7;
  utc.setUTCDate(utc.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(utc.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(
    ((utc.getTime() - yearStart.getTime()) / 86400000 + 1) / 7
  );
  return `${utc.getUTCFullYear()}-W${String(weekNo).padStart(2, "0")}`;
}

export function getDefaultPeriodKey(
  periodType: LeaderboardPeriodType,
  now: Date = new Date()
): string {
  const parts = toDhakaParts(now);
  const pad = (n: number) => String(n).padStart(2, "0");
  if (periodType === "weekly") return getIsoWeekKey(now);
  if (periodType === "monthly") return `${parts.year}-${pad(parts.month)}`;
  if (periodType === "yearly") return String(parts.year);
  return "all";
}

export function isValidPeriodKey(
  periodType: LeaderboardPeriodType,
  key: string
): boolean {
  if (periodType === "weekly") return /^\d{4}-W(0[1-9]|[1-4]\d|5[0-3])$/.test(key);
  if (periodType === "monthly") return /^\d{4}-(0[1-9]|1[0-2])$/.test(key);
  if (periodType === "yearly") return /^\d{4}$/.test(key);
  return key === "all";
}

/**
 * Pure ranking helper enforcing Section 11 minimums (3 weekly, 10 monthly, 30 yearly/overall)
 * and one-trade-per-copied-idea aggregation.
 */
export function rankClosedTradesForLeaderboard(
  periodType: LeaderboardPeriodType,
  trades: Array<{
    id: string;
    user_id: string;
    username: string;
    net_r: number;
    result: "win" | "loss" | "breakeven";
  }>,
  flagsByUser: Map<string, number>
): LeaderboardEntry[] {
  const minRequired = LEADERBOARD_MIN_TRADES[periodType];
  const byUser = new Map<
    string,
    {
      username: string;
      tradeIds: Set<string>;
      netR: number;
      wins: number;
      losses: number;
    }
  >();

  for (const t of trades) {
    let agg = byUser.get(t.user_id);
    if (!agg) {
      agg = {
        username: t.username,
        tradeIds: new Set(),
        netR: 0,
        wins: 0,
        losses: 0,
      };
      byUser.set(t.user_id, agg);
    }
    if (agg.tradeIds.has(t.id)) continue; // Copied trade counts ONCE
    agg.tradeIds.add(t.id);
    agg.netR += t.net_r;
    if (t.result === "win") agg.wins += 1;
    else if (t.result === "loss") agg.losses += 1;
  }

  const rows: LeaderboardEntry[] = Array.from(byUser.entries()).map(
    ([uid, agg]) => {
      const count = agg.tradeIds.size;
      const decided = agg.wins + agg.losses;
      return {
        user_id: uid,
        username: agg.username,
        display_name: agg.username,
        net_r: Number(agg.netR.toFixed(2)),
        trade_count: count,
        wins: agg.wins,
        losses: agg.losses,
        win_rate_pct:
          decided > 0 ? Number(((agg.wins / decided) * 100).toFixed(1)) : null,
        discipline_flags_count: flagsByUser.get(uid) ?? 0,
        min_required: minRequired,
        is_ranked: count >= minRequired,
        live_rank: null,
        previous_rank: null,
        rank_delta: null,
      };
    }
  );

  const ranked = rows
    .filter((r) => r.is_ranked)
    .sort(
      (a, b) =>
        b.net_r - a.net_r ||
        b.trade_count - a.trade_count ||
        a.username.localeCompare(b.username)
    )
    .map((r, idx) => ({ ...r, live_rank: idx + 1 }));

  const unranked = rows
    .filter((r) => !r.is_ranked)
    .sort((a, b) => b.net_r - a.net_r || a.username.localeCompare(b.username));

  return [...ranked, ...unranked];
}
