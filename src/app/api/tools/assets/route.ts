import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiSession } from "@/lib/auth/session";

const assetConfigSchema = z.object({
  symbol: z.string().trim().toUpperCase().min(1).max(30),
  contract_size: z.number().positive(),
  pip_or_tick_size: z.number().positive().nullable().optional(),
});

export async function GET() {
  const auth = await requireApiSession();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const { data, error } = await auth.supabase
    .from("asset_configs")
    .select("*")
    .eq("user_id", auth.ctx.user.id)
    .order("symbol", { ascending: true });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }
  return NextResponse.json({ configs: data ?? [] });
}

export async function PUT(request: Request) {
  const auth = await requireApiSession();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  try {
    const body = await request.json();
    const parsed = assetConfigSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid asset config" },
        { status: 400 }
      );
    }

    const { data, error } = await auth.supabase
      .from("asset_configs")
      .upsert(
        {
          user_id: auth.ctx.user.id,
          symbol: parsed.data.symbol,
          contract_size: parsed.data.contract_size,
          pip_or_tick_size: parsed.data.pip_or_tick_size ?? null,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "user_id,symbol" }
      )
      .select("*")
      .single();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    return NextResponse.json({ config: data });
  } catch {
    return NextResponse.json({ error: "Invalid request payload" }, { status: 400 });
  }
}

export async function DELETE(request: Request) {
  const auth = await requireApiSession();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  const { searchParams } = new URL(request.url);
  const symbol = searchParams.get("symbol")?.toUpperCase();
  if (!symbol) {
    return NextResponse.json({ error: "Symbol required" }, { status: 400 });
  }
  await auth.supabase
    .from("asset_configs")
    .delete()
    .eq("user_id", auth.ctx.user.id)
    .eq("symbol", symbol);
  return NextResponse.json({ ok: true });
}
