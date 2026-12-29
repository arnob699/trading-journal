import { NextResponse } from "next/server";
import { requireApiSession } from "@/lib/auth/session";
import { computeTradeLockAt } from "@/lib/time/dhaka";
import { isEditableAtTime } from "@/lib/trades/calculations";
import { fetchSingleTrade } from "@/lib/trades/server-queries";
import { partialCloseInputSchema } from "@/lib/validation/trades";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiSession();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const { id } = await context.params;
  const trade = await fetchSingleTrade(auth.supabase, auth.ctx.user.id, id);
  if (!trade) {
    return NextResponse.json({ error: "Trade not found" }, { status: 404 });
  }

  try {
    const body = await request.json();
    const parsed = partialCloseInputSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid partial close" },
        { status: 400 }
      );
    }

    const input = parsed.data;
    const ta = trade.trade_accounts.find((x) => x.id === input.trade_account_id);
    if (!ta) {
      return NextResponse.json(
        { error: "Trade account not found on this trade." },
        { status: 404 }
      );
    }

    if (input.lot_size > Number(ta.remaining_lot_size) + 1e-6) {
      return NextResponse.json(
        {
          error: `Lot size exceeds remaining lots (${ta.remaining_lot_size}).`,
        },
        { status: 400 }
      );
    }

    const serverNow = new Date();
    const closedAt = new Date(input.closed_at);
    const openedAt = new Date(trade.opened_at);

    if (closedAt.getTime() > serverNow.getTime()) {
      return NextResponse.json(
        { error: "Partial close time cannot be in the future." },
        { status: 400 }
      );
    }
    if (closedAt.getTime() < openedAt.getTime()) {
      return NextResponse.json(
        { error: "Partial close time cannot be before opening time." },
        { status: 400 }
      );
    }

    const lockAt = computeTradeLockAt(closedAt);
    if (!isEditableAtTime(lockAt.toISOString(), serverNow)) {
      return NextResponse.json(
        { error: "Backdated partial close past lock deadline is not allowed." },
        { status: 423 }
      );
    }

    const { error } = await auth.supabase.from("trade_partial_closes").insert({
      trade_id: id,
      trade_account_id: ta.id,
      user_id: auth.ctx.user.id,
      closed_at: closedAt.toISOString(),
      closed_date_dhaka: "2000-01-01",
      exit_price: input.exit_price,
      lot_size: input.lot_size,
      net_pnl_amount: input.net_pnl_amount,
      net_pnl_usd: input.net_pnl_amount * Number(ta.usd_conversion_rate),
      close_lock_at: lockAt.toISOString(),
    });

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    const updated = await fetchSingleTrade(auth.supabase, auth.ctx.user.id, id);
    return NextResponse.json({ trade: updated }, { status: 201 });
  } catch {
    return NextResponse.json({ error: "Invalid request payload" }, { status: 400 });
  }
}
