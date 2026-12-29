import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiSession } from "@/lib/auth/session";

const limitsSchema = z.object({
  daily_max_trades: z.number().int().positive().nullable(),
  daily_max_loss_r: z.number().positive().nullable(),
});

export async function PATCH(request: Request) {
  const auth = await requireApiSession();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  try {
    const body = await request.json();
    const parsed = limitsSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid daily limits" },
        { status: 400 }
      );
    }

    const { data, error } = await auth.supabase
      .from("profiles")
      .update({
        daily_max_trades: parsed.data.daily_max_trades,
        daily_max_loss_r: parsed.data.daily_max_loss_r,
      })
      .eq("id", auth.ctx.user.id)
      .select("daily_max_trades, daily_max_loss_r")
      .single();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    return NextResponse.json({ limits: data });
  } catch {
    return NextResponse.json({ error: "Invalid request payload" }, { status: 400 });
  }
}
