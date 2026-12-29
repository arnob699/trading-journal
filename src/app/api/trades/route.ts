import { NextResponse } from "next/server";
import { requireApiSession } from "@/lib/auth/session";
import { computeTradeLockAt } from "@/lib/time/dhaka";
import {
  computeRuleViolation,
  isEditableAtTime,
} from "@/lib/trades/calculations";
import { fetchSingleTrade, fetchUserTrades } from "@/lib/trades/server-queries";
import { tradeOpenInputSchema } from "@/lib/validation/trades";

export async function GET() {
  const auth = await requireApiSession();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const trades = await fetchUserTrades(auth.supabase, auth.ctx.user.id);
  return NextResponse.json({ trades });
}

export async function POST(request: Request) {
  const auth = await requireApiSession();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  try {
    const body = await request.json();
    const parsed = tradeOpenInputSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid trade input" },
        { status: 400 }
      );
    }

    const input = parsed.data;
    const serverNow = new Date();
    const openedAt = new Date(input.opened_at);

    if (openedAt.getTime() > serverNow.getTime()) {
      return NextResponse.json(
        { error: "Opening time cannot be in the future." },
        { status: 400 }
      );
    }

    const entryLockAt = computeTradeLockAt(openedAt);
    if (!isEditableAtTime(entryLockAt.toISOString(), serverNow)) {
      return NextResponse.json(
        {
          error:
            "Backdated trades past the 23:59:59 / 02:00 BST entry lock are not allowed.",
        },
        { status: 423 }
      );
    }

    // Deduplicate accounts
    const accountIds = input.accounts.map((a) => a.account_id);
    if (new Set(accountIds).size !== accountIds.length) {
      return NextResponse.json(
        { error: "Each account can only be selected once per trade." },
        { status: 400 }
      );
    }

    // Validate immediate_close if supplied
    let closedAt: Date | null = null;
    if (input.immediate_close) {
      closedAt = new Date(input.immediate_close.closed_at);
      if (closedAt.getTime() > serverNow.getTime()) {
        return NextResponse.json(
          { error: "Closing time cannot be in the future." },
          { status: 400 }
        );
      }
      if (closedAt.getTime() < openedAt.getTime()) {
        return NextResponse.json(
          { error: "Closing time cannot be before opening time." },
          { status: 400 }
        );
      }
      const closeLockAt = computeTradeLockAt(closedAt);
      if (!isEditableAtTime(closeLockAt.toISOString(), serverNow)) {
        return NextResponse.json(
          { error: "Closing time is past its edit lock deadline." },
          { status: 423 }
        );
      }
    }

    // Verify accounts belong to user and check breach timestamps
    const { data: userAccounts, error: accErr } = await auth.supabase
      .from("accounts")
      .select("*")
      .eq("user_id", auth.ctx.user.id)
      .in("id", accountIds);

    if (accErr || !userAccounts || userAccounts.length !== accountIds.length) {
      return NextResponse.json(
        { error: "One or more selected accounts are invalid." },
        { status: 400 }
      );
    }

    for (const acc of userAccounts) {
      if (
        acc.is_breached &&
        acc.breached_at &&
        openedAt.getTime() > new Date(acc.breached_at).getTime()
      ) {
        return NextResponse.json(
          {
            error: `Account "${acc.nickname}" is breached and cannot take trades opened after breach time.`,
          },
          { status: 409 }
        );
      }
    }

    // Verify strategy version ownership if selected
    let strategyIdForPref: string | null = null;
    const strategyVersionId = input.strategy_version_id ?? null;
    if (strategyVersionId) {
      const { data: sv } = await auth.supabase
        .from("strategy_versions")
        .select("id, strategy_id")
        .eq("id", strategyVersionId)
        .eq("user_id", auth.ctx.user.id)
        .maybeSingle();

      if (!sv) {
        return NextResponse.json(
          { error: "Selected strategy version not found." },
          { status: 404 }
        );
      }
      strategyIdForPref = sv.strategy_id;
    }

    const hasDefinedEdge = strategyVersionId ? input.has_defined_edge : false;
    const isRuleViolation = computeRuleViolation(
      strategyVersionId,
      input.rule_checks
    );

    const { data: insertedTrade, error: tradeErr } = await auth.supabase
      .from("trades")
      .insert({
        user_id: auth.ctx.user.id,
        asset: input.asset,
        direction: input.direction,
        opened_at: openedAt.toISOString(),
        opened_date_dhaka: "2000-01-01", // overwritten by DB trigger
        entry_price: input.entry_price,
        stop_loss: input.stop_loss ?? null,
        take_profit: input.take_profit ?? null,
        strategy_version_id: strategyVersionId,
        rule_checks: input.rule_checks,
        has_defined_edge: hasDefinedEdge,
        is_rule_violation: isRuleViolation,
        risk_followed: input.risk_followed,
        emotion_tag: input.emotion_tag || null,
        status: "open",
        entry_lock_at: entryLockAt.toISOString(),
      })
      .select("*")
      .single();

    if (tradeErr || !insertedTrade) {
      return NextResponse.json(
        { error: tradeErr?.message ?? "Failed to create trade" },
        { status: 400 }
      );
    }

    // Insert per-account allocations
    const accountMap = new Map(userAccounts.map((a) => [a.id, a]));
    const pnlMap = new Map(
      (input.immediate_close?.account_pnls ?? []).map((p) => [
        p.account_id,
        p.net_pnl_amount,
      ])
    );

    const taInserts = input.accounts.map((alloc) => {
      const acc = accountMap.get(alloc.account_id)!;
      const riskPct = (alloc.initial_risk_amount / Number(acc.size)) * 100;
      const rate = Number(acc.usd_conversion_rate);
      const immediatePnl = input.immediate_close
        ? pnlMap.get(alloc.account_id) ?? null
        : null;
      return {
        trade_id: insertedTrade.id,
        account_id: alloc.account_id,
        user_id: auth.ctx.user.id,
        lot_size: alloc.lot_size,
        remaining_lot_size: input.immediate_close ? 0 : alloc.lot_size,
        initial_risk_amount: alloc.initial_risk_amount,
        usd_conversion_rate: rate,
        initial_risk_usd: alloc.initial_risk_amount * rate,
        risk_percent: riskPct,
        exceeds_account_limit: riskPct > Number(acc.max_risk_per_trade),
        net_pnl_amount: immediatePnl,
        net_pnl_usd: immediatePnl !== null ? immediatePnl * rate : null,
        status: input.immediate_close ? "closed" : "open",
        closed_at: closedAt ? closedAt.toISOString() : null,
      };
    });

    const { error: taErr } = await auth.supabase
      .from("trade_accounts")
      .insert(taInserts);

    if (taErr) {
      await auth.supabase.from("trades").delete().eq("id", insertedTrade.id);
      return NextResponse.json({ error: taErr.message }, { status: 400 });
    }

    // If immediate close was provided, update close metadata on parent trade
    if (input.immediate_close && closedAt) {
      const { error: closeErr } = await auth.supabase
        .from("trades")
        .update({
          closed_at: closedAt.toISOString(),
          exit_price: input.immediate_close.exit_price,
          mistake_tags: input.immediate_close.mistake_tags,
          exit_notes: input.immediate_close.exit_notes || null,
          status: "closed",
        })
        .eq("id", insertedTrade.id);

      if (closeErr) {
        await auth.supabase.from("trades").delete().eq("id", insertedTrade.id);
        return NextResponse.json({ error: closeErr.message }, { status: 400 });
      }
    }

    // Attach open & close charts
    const allCharts = [
      ...input.charts.map((c) => ({ ...c, phase: "open" as const })),
      ...(input.immediate_close?.charts ?? []).map((c) => ({
        ...c,
        phase: "close" as const,
      })),
    ];

    if (allCharts.length > 0) {
      const chartRows = allCharts.map((c) => ({
        trade_id: insertedTrade.id,
        user_id: auth.ctx.user.id,
        phase: c.phase,
        source_type: c.source_type,
        tradingview_url: c.source_type === "tradingview_link" ? c.tradingview_url : null,
        storage_path: c.source_type === "storage_image" ? c.storage_path : null,
        reason: c.reason || null,
        is_shared: false,
      }));
      await auth.supabase.from("trade_charts").insert(chartRows);
    }

    // Remember user's last account(s), asset, and strategy; clear open draft
    await Promise.all([
      auth.supabase
        .from("profiles")
        .update({
          last_account_ids: accountIds,
          last_asset: input.asset,
          last_strategy_id: strategyIdForPref,
        })
        .eq("id", auth.ctx.user.id),
      auth.supabase
        .from("trade_drafts")
        .delete()
        .eq("user_id", auth.ctx.user.id)
        .is("trade_id", null),
    ]);

    const fullTrade = await fetchSingleTrade(
      auth.supabase,
      auth.ctx.user.id,
      insertedTrade.id
    );

    return NextResponse.json({ trade: fullTrade }, { status: 201 });
  } catch {
    return NextResponse.json({ error: "Invalid request payload" }, { status: 400 });
  }
}
