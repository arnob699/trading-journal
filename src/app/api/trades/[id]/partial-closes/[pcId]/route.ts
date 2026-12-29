import { NextResponse } from "next/server";
import { requireApiSession } from "@/lib/auth/session";
import { computeTradeLockAt } from "@/lib/time/dhaka";
import { isEditableAtTime } from "@/lib/trades/calculations";
import { fetchSingleTrade } from "@/lib/trades/server-queries";
import { partialCloseInputSchema } from "@/lib/validation/trades";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string; pcId: string }> }
) {
  const auth = await requireApiSession();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const { id, pcId } = await context.params;
  const trade = await fetchSingleTrade(auth.supabase, auth.ctx.user.id, id);
  if (!trade) {
    return NextResponse.json({ error: "Trade not found" }, { status: 404 });
  }

  const existingPc = trade.partial_closes.find((pc) => pc.id === pcId);
  if (!existingPc) {
    return NextResponse.json({ error: "Partial close not found" }, { status: 404 });
  }

  const serverNow = new Date();
  if (!isEditableAtTime(existingPc.close_lock_at, serverNow)) {
    return NextResponse.json(
      { error: "This partial close is locked and read-only." },
      { status: 423 }
    );
  }

  try {
    const body = await request.json();
    const parsed = partialCloseInputSchema.safeParse({
      ...body,
      trade_account_id: existingPc.trade_account_id,
    });
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid partial close" },
        { status: 400 }
      );
    }

    const closedAt = new Date(parsed.data.closed_at);
    if (closedAt.getTime() > serverNow.getTime()) {
      return NextResponse.json(
        { error: "Partial close time cannot be in the future." },
        { status: 400 }
      );
    }
    if (closedAt.getTime() < new Date(trade.opened_at).getTime()) {
      return NextResponse.json(
        { error: "Partial close time cannot be before opening time." },
        { status: 400 }
      );
    }
    if (!isEditableAtTime(computeTradeLockAt(closedAt).toISOString(), serverNow)) {
      return NextResponse.json(
        { error: "Cannot move partial close into an already locked period." },
        { status: 423 }
      );
    }

    const { error } = await auth.supabase
      .from("trade_partial_closes")
      .update({
        closed_at: closedAt.toISOString(),
        exit_price: parsed.data.exit_price,
        lot_size: parsed.data.lot_size,
        net_pnl_amount: parsed.data.net_pnl_amount,
      })
      .eq("id", pcId)
      .eq("user_id", auth.ctx.user.id);

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    const updated = await fetchSingleTrade(auth.supabase, auth.ctx.user.id, id);
    return NextResponse.json({ trade: updated });
  } catch {
    return NextResponse.json({ error: "Invalid request payload" }, { status: 400 });
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string; pcId: string }> }
) {
  const auth = await requireApiSession();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const { id, pcId } = await context.params;
  const trade = await fetchSingleTrade(auth.supabase, auth.ctx.user.id, id);
  if (!trade) {
    return NextResponse.json({ error: "Trade not found" }, { status: 404 });
  }

  const existingPc = trade.partial_closes.find((pc) => pc.id === pcId);
  if (!existingPc) {
    return NextResponse.json({ error: "Partial close not found" }, { status: 404 });
  }

  if (!isEditableAtTime(existingPc.close_lock_at, new Date())) {
    return NextResponse.json(
      { error: "This partial close is locked and cannot be deleted." },
      { status: 423 }
    );
  }

  const { error } = await auth.supabase
    .from("trade_partial_closes")
    .delete()
    .eq("id", pcId)
    .eq("user_id", auth.ctx.user.id);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 423 });
  }

  const updated = await fetchSingleTrade(auth.supabase, auth.ctx.user.id, id);
  return NextResponse.json({ trade: updated });
}
