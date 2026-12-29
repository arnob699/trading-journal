import { NextResponse } from "next/server";
import { requireApiSession } from "@/lib/auth/session";
import { z } from "zod";

const shareChartSchema = z.object({
  share: z.boolean(),
  confirm_no_private_info: z.boolean().optional(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string; chartId: string }> }
) {
  const auth = await requireApiSession();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const { id, chartId } = await context.params;

  try {
    const body = await request.json();
    const parsed = shareChartSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid share input" }, { status: 400 });
    }

    if (parsed.data.share && !parsed.data.confirm_no_private_info) {
      return NextResponse.json(
        {
          error:
            "You must confirm the screenshot shows no lot size, money, broker, or strategy name before sharing.",
        },
        { status: 400 }
      );
    }

    const { data: updated, error } = await auth.supabase
      .from("trade_charts")
      .update({
        is_shared: parsed.data.share,
        privacy_confirmed_at: parsed.data.share
          ? new Date().toISOString()
          : null,
      })
      .eq("id", chartId)
      .eq("trade_id", id)
      .eq("user_id", auth.ctx.user.id)
      .select("id, is_shared, privacy_confirmed_at")
      .single();

    if (error || !updated) {
      return NextResponse.json(
        { error: error?.message ?? "Chart not found" },
        { status: error ? 400 : 404 }
      );
    }

    return NextResponse.json({ chart: updated });
  } catch {
    return NextResponse.json({ error: "Invalid request payload" }, { status: 400 });
  }
}
