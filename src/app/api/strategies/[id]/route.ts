import { NextResponse } from "next/server";
import { requireApiSession } from "@/lib/auth/session";
import { strategyInputSchema } from "@/lib/validation/trades";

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

    // Archive / Unarchive action
    if (typeof body.is_archived === "boolean" && Object.keys(body).length === 1) {
      const { data: updated, error } = await auth.supabase
        .from("strategies")
        .update({
          is_archived: body.is_archived,
          archived_at: body.is_archived ? new Date().toISOString() : null,
        })
        .eq("id", id)
        .eq("user_id", auth.ctx.user.id)
        .select("*")
        .single();

      if (error || !updated) {
        return NextResponse.json(
          { error: error?.message ?? "Strategy not found" },
          { status: error ? 400 : 404 }
        );
      }

      return NextResponse.json({ strategy: updated });
    }

    // Create a new immutable version (never edits past versions or past trades)
    const parsed = strategyInputSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid strategy data" },
        { status: 400 }
      );
    }

    const { data: strategy } = await auth.supabase
      .from("strategies")
      .select("id")
      .eq("id", id)
      .eq("user_id", auth.ctx.user.id)
      .maybeSingle();

    if (!strategy) {
      return NextResponse.json({ error: "Strategy not found" }, { status: 404 });
    }

    const { data: latest } = await auth.supabase
      .from("strategy_versions")
      .select("version_number")
      .eq("strategy_id", id)
      .order("version_number", { ascending: false })
      .limit(1)
      .maybeSingle();

    const nextVersionNumber = (latest?.version_number ?? 0) + 1;
    const input = parsed.data;

    const { data: version, error: vErr } = await auth.supabase
      .from("strategy_versions")
      .insert({
        strategy_id: id,
        user_id: auth.ctx.user.id,
        version_number: nextVersionNumber,
        name: input.name,
        description_bullets: input.description_bullets,
        rules: input.rules,
        has_backtested_edge: input.has_backtested_edge,
        backtest_sample_size: input.backtest_sample_size ?? null,
        backtest_win_rate: input.backtest_win_rate ?? null,
        backtest_avg_r: input.backtest_avg_r ?? null,
      })
      .select("*")
      .single();

    if (vErr || !version) {
      return NextResponse.json(
        { error: vErr?.message ?? "Failed to create strategy version" },
        { status: 400 }
      );
    }

    await auth.supabase
      .from("strategies")
      .update({
        current_version_id: version.id,
        updated_at: new Date().toISOString(),
      })
      .eq("id", id);

    return NextResponse.json({ version });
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
    .from("strategies")
    .delete()
    .eq("id", id)
    .eq("user_id", auth.ctx.user.id);

  if (error) {
    const isUsed =
      error.message.toLowerCase().includes("archive") ||
      error.code === "23503";
    return NextResponse.json(
      {
        error: isUsed
          ? "Strategies with trades cannot be deleted; archive instead."
          : error.message,
      },
      { status: isUsed ? 409 : 400 }
    );
  }

  return NextResponse.json({ ok: true });
}
