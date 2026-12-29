import { NextResponse } from "next/server";
import { requireApiSession } from "@/lib/auth/session";
import {
  getDefaultPeriodKey,
  isValidPeriodKey,
  type LeaderboardPeriodType,
} from "@/lib/leaderboard/periods";

export async function GET(request: Request) {
  const auth = await requireApiSession();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const { searchParams } = new URL(request.url);
  const rawPeriod = searchParams.get("period") ?? "monthly";
  const periodType: LeaderboardPeriodType =
    rawPeriod === "weekly" ||
    rawPeriod === "monthly" ||
    rawPeriod === "yearly" ||
    rawPeriod === "overall"
      ? rawPeriod
      : "monthly";

  const requestedKey =
    searchParams.get("key") || getDefaultPeriodKey(periodType);

  if (!isValidPeriodKey(periodType, requestedKey)) {
    return NextResponse.json(
      { error: "Invalid period selector format" },
      { status: 400 }
    );
  }

  const { data, error } = await auth.supabase.rpc("get_leaderboard_period", {
    p_period_type: periodType,
    p_period_key: requestedKey,
  });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  return NextResponse.json({
    periodType,
    periodKey: requestedKey,
    selfReported: true,
    rows: data ?? [],
  });
}
