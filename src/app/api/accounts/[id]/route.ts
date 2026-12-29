import { NextResponse } from "next/server";
import { requireApiSession } from "@/lib/auth/session";
import { accountInputSchema } from "@/lib/validation/accounts";
import { computeAccountMetrics } from "@/lib/accounts/estimates";
import type { AccountWithEstimates } from "@/lib/types/database";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiSession();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const { id } = await context.params;
  const { data, error } = await auth.supabase.rpc("get_accounts_with_estimates");
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const account = ((data ?? []) as AccountWithEstimates[]).find(
    (item) => item.id === id
  );
  if (!account) {
    return NextResponse.json({ error: "Account not found" }, { status: 404 });
  }

  return NextResponse.json({
    account: {
      ...account,
      estimates: computeAccountMetrics(account),
    },
  });
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiSession();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const { id } = await context.params;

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
      .update({
        account_type: input.account_type,
        firm_or_broker_name: input.firm_or_broker_name,
        nickname: input.nickname,
        size: input.size,
        currency: input.currency,
        usd_conversion_rate: input.currency === "USD" ? 1 : input.usd_conversion_rate,
        phase: input.phase ?? null,
        daily_loss_limit: input.daily_loss_limit,
        max_drawdown: input.max_drawdown,
        profit_target: input.profit_target,
        max_risk_per_trade: input.max_risk_per_trade,
      })
      .eq("id", id)
      .eq("user_id", auth.ctx.user.id)
      .select("*")
      .single();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    if (!data) {
      return NextResponse.json({ error: "Account not found" }, { status: 404 });
    }

    return NextResponse.json({ account: data });
  } catch {
    return NextResponse.json({ error: "Invalid request payload" }, { status: 400 });
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiSession();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const { id } = await context.params;
  const { error } = await auth.supabase
    .from("accounts")
    .delete()
    .eq("id", id)
    .eq("user_id", auth.ctx.user.id);

  if (error) {
    const isTradeConstraint =
      error.message.toLowerCase().includes("trades") ||
      error.code === "23503";
    return NextResponse.json(
      {
        error: isTradeConstraint
          ? "Accounts with trades cannot be deleted."
          : error.message,
      },
      { status: isTradeConstraint ? 409 : 400 }
    );
  }

  return NextResponse.json({ ok: true });
}
