import { NextResponse } from "next/server";
import { requireApiSession } from "@/lib/auth/session";
import { fetchUserStrategies } from "@/lib/trades/server-queries";
import { strategyInputSchema } from "@/lib/validation/trades";

export async function GET() {
  const auth = await requireApiSession();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const strategies = await fetchUserStrategies(auth.supabase, auth.ctx.user.id);
  return NextResponse.json({ strategies });
}

export async function POST(request: Request) {
  const auth = await requireApiSession();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  try {
    const body = await request.json();
    const parsed = strategyInputSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid strategy data" },
        { status: 400 }
      );
    }

    const input = parsed.data;
    const { data: strategy, error: sErr } = await auth.supabase
      .from("strategies")
      .insert({ user_id: auth.ctx.user.id })
      .select("*")
      .single();

    if (sErr || !strategy) {
      return NextResponse.json(
        { error: sErr?.message ?? "Could not create strategy" },
        { status: 400 }
      );
    }

    const { data: version, error: vErr } = await auth.supabase
      .from("strategy_versions")
      .insert({
        strategy_id: strategy.id,
        user_id: auth.ctx.user.id,
        version_number: 1,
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
      await auth.supabase.from("strategies").delete().eq("id", strategy.id);
      return NextResponse.json(
        { error: vErr?.message ?? "Could not create strategy version" },
        { status: 400 }
      );
    }

    await auth.supabase
      .from("strategies")
      .update({ current_version_id: version.id })
      .eq("id", strategy.id);

    return NextResponse.json(
      {
        strategy: {
          ...strategy,
          current_version_id: version.id,
          current_version: version,
          versions: [version],
          trade_count: 0,
        },
      },
      { status: 201 }
    );
  } catch {
    return NextResponse.json({ error: "Invalid request payload" }, { status: 400 });
  }
}
