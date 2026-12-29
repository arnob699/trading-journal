import { NextResponse } from "next/server";
import { requireAdminApiSession } from "@/lib/auth/admin";
import { createAdminClient } from "@/lib/supabase/admin";
import { fetchUserTrades } from "@/lib/trades/server-queries";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdminApiSession();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const { id } = await context.params;
  const admin = createAdminClient();

  const [profileRes, accountsRes, trades, fbRes, flagsRes, strategiesRes] =
    await Promise.all([
      admin.from("profiles").select("*").eq("id", id).maybeSingle(),
      admin
        .from("accounts")
        .select("*")
        .eq("user_id", id)
        .order("created_at", { ascending: false }),
      fetchUserTrades(admin, id, 500),
      admin
        .from("daily_feedback")
        .select("*")
        .eq("user_id", id)
        .order("feedback_date", { ascending: false }),
      admin
        .from("discipline_flags")
        .select("*")
        .eq("user_id", id)
        .order("flag_date", { ascending: false }),
      admin
        .from("strategy_versions")
        .select("*")
        .eq("user_id", id)
        .order("created_at", { ascending: false }),
    ]);

  if (!profileRes.data) {
    return NextResponse.json({ error: "Trader not found" }, { status: 404 });
  }

  return NextResponse.json({
    profile: profileRes.data,
    accounts: accountsRes.data ?? [],
    trades,
    feedback: fbRes.data ?? [],
    flags: flagsRes.data ?? [],
    strategies: strategiesRes.data ?? [],
  });
}
