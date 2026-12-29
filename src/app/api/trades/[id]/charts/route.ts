import { NextResponse } from "next/server";
import { requireApiSession } from "@/lib/auth/session";
import { tradeChartInputSchema } from "@/lib/validation/trades";
import { isEditableAtTime } from "@/lib/trades/calculations";

export async function POST(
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
    const parsed = tradeChartInputSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid chart input" },
        { status: 400 }
      );
    }

    const { data: trade } = await auth.supabase
      .from("trades")
      .select("id, entry_lock_at, close_lock_at")
      .eq("id", id)
      .eq("user_id", auth.ctx.user.id)
      .maybeSingle();

    if (!trade) {
      return NextResponse.json({ error: "Trade not found" }, { status: 404 });
    }

    const lockAt =
      parsed.data.phase === "open" ? trade.entry_lock_at : trade.close_lock_at;
    if (lockAt && !isEditableAtTime(lockAt)) {
      return NextResponse.json(
        { error: "Charts for this phase are locked" },
        { status: 423 }
      );
    }

    if (
      parsed.data.source_type === "storage_image" &&
      !parsed.data.storage_path?.startsWith(`${auth.ctx.user.id}/`)
    ) {
      return NextResponse.json(
        { error: "Invalid chart storage ownership" },
        { status: 403 }
      );
    }

    const { data: chart, error } = await auth.supabase
      .from("trade_charts")
      .insert({
        trade_id: id,
        user_id: auth.ctx.user.id,
        phase: parsed.data.phase,
        source_type: parsed.data.source_type,
        tradingview_url: parsed.data.tradingview_url ?? null,
        storage_path: parsed.data.storage_path ?? null,
        reason: parsed.data.reason ?? null,
        is_shared: false,
      })
      .select("*")
      .single();

    if (error || !chart) {
      return NextResponse.json(
        { error: error?.message ?? "Failed to attach chart" },
        { status: 400 }
      );
    }

    let signedUrl: string | null = null;
    if (chart.source_type === "storage_image" && chart.storage_path) {
      const { data: signed } = await auth.supabase.storage
        .from("trade-charts")
        .createSignedUrl(chart.storage_path, 300);
      signedUrl = signed?.signedUrl ?? null;
    }

    return NextResponse.json(
      { chart: { ...chart, signed_url: signedUrl } },
      { status: 201 }
    );
  } catch {
    return NextResponse.json({ error: "Invalid request payload" }, { status: 400 });
  }
}
