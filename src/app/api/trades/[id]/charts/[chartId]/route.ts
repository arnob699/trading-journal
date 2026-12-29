import { NextResponse } from "next/server";
import { requireApiSession } from "@/lib/auth/session";
import { isEditableAtTime } from "@/lib/trades/calculations";

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string; chartId: string }> }
) {
  const auth = await requireApiSession();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const { id, chartId } = await context.params;

  const [{ data: trade }, { data: chart }] = await Promise.all([
    auth.supabase
      .from("trades")
      .select("id, entry_lock_at, close_lock_at")
      .eq("id", id)
      .eq("user_id", auth.ctx.user.id)
      .maybeSingle(),
    auth.supabase
      .from("trade_charts")
      .select("*")
      .eq("id", chartId)
      .eq("trade_id", id)
      .eq("user_id", auth.ctx.user.id)
      .maybeSingle(),
  ]);

  if (!trade || !chart) {
    return NextResponse.json({ error: "Chart not found" }, { status: 404 });
  }

  const lockAt =
    chart.phase === "open" ? trade.entry_lock_at : trade.close_lock_at;
  if (lockAt && !isEditableAtTime(lockAt)) {
    return NextResponse.json(
      { error: "Chart is locked and cannot be deleted" },
      { status: 423 }
    );
  }

  const { error } = await auth.supabase
    .from("trade_charts")
    .delete()
    .eq("id", chartId)
    .eq("user_id", auth.ctx.user.id);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 423 });
  }

  if (chart.source_type === "storage_image" && chart.storage_path) {
    await auth.supabase.storage
      .from("trade-charts")
      .remove([chart.storage_path]);
  }

  return NextResponse.json({ ok: true });
}
