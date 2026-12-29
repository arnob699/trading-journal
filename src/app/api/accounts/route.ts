import { NextResponse } from "next/server";
import { requireApiSession } from "@/lib/auth/session";
import { accountInputSchema } from "@/lib/validation/accounts";
import {
  computeAccountMetrics,
  computeOverallSummary,
} from "@/lib/accounts/estimates";
import type { AccountWithEstimates } from "@/lib/types/database";

export async function GET() {
  const auth = await requireApiSession();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const { data, error } = await auth.supabase.rpc("get_accounts_with_estimates");
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const rows = (data ?? []) as AccountWithEstimates[];
  const accounts = rows.map((acc) => ({
    ...acc,
    estimates: computeAccountMetrics(acc),
  }));
  const overall = computeOverallSummary(rows);

  return NextResponse.json({ accounts, overall });
}

export async function POST(request: Request) {
  const auth = await requireApiSession();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  try {
    const body = await request.json();
    const parsed = accountInputSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid account input" },
        { status: 400 }
      );
    }

    const input = parsed.data;
    const { data, error } = await auth.supabase
      .from("accounts")
      .insert({
        user_id: auth.ctx.user.id,
        account_type: input.account_type,
        firm_or_broker_name: input.firm_or_broker_name,
        nickname: input.nickname,
        size: input.size,
        currency: input.currency,
        usd_conversion_rate: input.currency === "USD" ? 1 : input.usd_conversion_rate,
        phase: input.account_type === "prop_firm" ? input.phase ?? null : input.phase ?? null,
        daily_loss_limit: input.daily_loss_limit,
        max_drawdown: input.max_drawdown,
        profit_target: input.profit_target,
        max_risk_per_trade: input.max_risk_per_trade,
      })
      .select("*")
      .single();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    return NextResponse.json({ account: data }, { status: 201 });
  } catch {
    return NextResponse.json({ error: "Invalid request payload" }, { status: 400 });
  }
}
