import { NextResponse } from "next/server";
import { requireApiSession } from "@/lib/auth/session";
import { tradeDraftSchema } from "@/lib/validation/trades";

export async function GET(request: Request) {
  const auth = await requireApiSession();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const { searchParams } = new URL(request.url);
  const tradeId = searchParams.get("tradeId");

  let query = auth.supabase
    .from("trade_drafts")
    .select("*")
    .eq("user_id", auth.ctx.user.id);

  query = tradeId ? query.eq("trade_id", tradeId) : query.is("trade_id", null);

  const { data, error } = await query.maybeSingle();
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  return NextResponse.json({ draft: data ?? null });
}

export async function PUT(request: Request) {
  const auth = await requireApiSession();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  try {
    const body = await request.json();
    const parsed = tradeDraftSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid draft payload" }, { status: 400 });
    }

    const tradeId = parsed.data.trade_id ?? null;
    const nowIso = new Date().toISOString();

    let existingQuery = auth.supabase
      .from("trade_drafts")
      .select("id")
      .eq("user_id", auth.ctx.user.id);
    existingQuery = tradeId
      ? existingQuery.eq("trade_id", tradeId)
      : existingQuery.is("trade_id", null);
    const { data: existing } = await existingQuery.maybeSingle();

    if (existing) {
      const { data, error } = await auth.supabase
        .from("trade_drafts")
        .update({ payload: parsed.data.payload, updated_at: nowIso })
        .eq("id", existing.id)
        .select("*")
        .single();
      if (error) {
        return NextResponse.json({ error: error.message }, { status: 400 });
      }
      return NextResponse.json({ draft: data });
    }

    const { data, error } = await auth.supabase
      .from("trade_drafts")
      .insert({
        user_id: auth.ctx.user.id,
        trade_id: tradeId,
        payload: parsed.data.payload,
        updated_at: nowIso,
      })
      .select("*")
      .single();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    return NextResponse.json({ draft: data });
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
  const tradeId = searchParams.get("tradeId");

  let query = auth.supabase
    .from("trade_drafts")
    .delete()
    .eq("user_id", auth.ctx.user.id);
  query = tradeId ? query.eq("trade_id", tradeId) : query.is("trade_id", null);

  await query;
  return NextResponse.json({ ok: true });
}
