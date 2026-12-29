import { NextResponse } from "next/server";
import { requireApiSession } from "@/lib/auth/session";
import { computeTradeLockAt } from "@/lib/time/dhaka";
import {
  computeRuleViolation,
  isEditableAtTime,
} from "@/lib/trades/calculations";
import { fetchSingleTrade } from "@/lib/trades/server-queries";
import {
  tradeEntryUpdateSchema,
  tradeFullCloseSchema,
} from "@/lib/validation/trades";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiSession();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const { id } = await context.params;
  const trade = await fetchSingleTrade(auth.supabase, auth.ctx.user.id, id);
  if (!trade) {
    return NextResponse.json({ error: "Trade not found" }, { status: 404 });
  }

  return NextResponse.json({ trade });
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiSession();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const { id } = await context.params;
  const existing = await fetchSingleTrade(auth.supabase, auth.ctx.user.id, id);
  if (!existing) {
    return NextResponse.json({ error: "Trade not found" }, { status: 404 });
  }

  try {
    const body = await request.json();
    const serverNow = new Date();

    if (body.action === "update_entry") {
      if (!isEditableAtTime(existing.entry_lock_at, serverNow)) {
        return NextResponse.json(
          { error: "Entry data is locked and read-only." },
          { status: 423 }
        );
      }

      const parsed = tradeEntryUpdateSchema.safeParse(body);
      if (!parsed.success) {
        return NextResponse.json(
          { error: parsed.error.issues[0]?.message ?? "Invalid entry update" },
          { status: 400 }
        );
      }

      const input = parsed.data;
      const openedAt = new Date(input.opened_at);
      if (openedAt.getTime() > serverNow.getTime()) {
        return NextResponse.json(
          { error: "Opening time cannot be in the future." },
          { status: 400 }
        );
      }
      if (!isEditableAtTime(computeTradeLockAt(openedAt).toISOString(), serverNow)) {
        return NextResponse.json(
          { error: "Cannot move opening time into an already locked period." },
          { status: 423 }
        );
      }

      const accountIds = input.accounts.map((a) => a.account_id);
      if (new Set(accountIds).size !== accountIds.length) {
        return NextResponse.json(
          { error: "Duplicate accounts are not allowed." },
          { status: 400 }
        );
      }

      const { data: userAccounts } = await auth.supabase
        .from("accounts")
        .select("*")
        .eq("user_id", auth.ctx.user.id)
        .in("id", accountIds);

      if (!userAccounts || userAccounts.length !== accountIds.length) {
        return NextResponse.json(
          { error: "Invalid accounts selected." },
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

      const strategyVersionId = input.strategy_version_id ?? null;
      const hasDefinedEdge = strategyVersionId ? input.has_defined_edge : false;
      const isRuleViolation = computeRuleViolation(
        strategyVersionId,
        input.rule_checks
      );

      const { error: updErr } = await auth.supabase
        .from("trades")
        .update({
          asset: input.asset,
          direction: input.direction,
          opened_at: openedAt.toISOString(),
          entry_price: input.entry_price,
          stop_loss: input.stop_loss ?? null,
          take_profit: input.take_profit ?? null,
          strategy_version_id: strategyVersionId,
          rule_checks: input.rule_checks,
          has_defined_edge: hasDefinedEdge,
          is_rule_violation: isRuleViolation,
          risk_followed: input.risk_followed,
          emotion_tag: input.emotion_tag || null,
        })
        .eq("id", id);

      if (updErr) {
        return NextResponse.json({ error: updErr.message }, { status: 423 });
      }

      // Sync trade_accounts cleanly while preserving any existing P&L/partial closes
      const existingByAcc = new Map(
        existing.trade_accounts.map((ta) => [ta.account_id, ta])
      );
      const nextSet = new Set(accountIds);

      for (const oldTa of existing.trade_accounts) {
        if (!nextSet.has(oldTa.account_id)) {
          const hasPartials = existing.partial_closes.some(
            (pc) => pc.trade_account_id === oldTa.id
          );
          if (hasPartials) {
            return NextResponse.json(
              {
                error:
                  "Cannot remove an account that already has partial closes.",
              },
              { status: 409 }
            );
          }
          await auth.supabase.from("trade_accounts").delete().eq("id", oldTa.id);
        }
      }

      const accMap = new Map(userAccounts.map((a) => [a.id, a]));
      for (const alloc of input.accounts) {
        const acc = accMap.get(alloc.account_id)!;
        const rate = Number(acc.usd_conversion_rate);
        const riskPct = (alloc.initial_risk_amount / Number(acc.size)) * 100;
        const prev = existingByAcc.get(alloc.account_id);

        if (prev) {
          const closedLots = existing.partial_closes
            .filter((pc) => pc.trade_account_id === prev.id)
            .reduce((sum, pc) => sum + Number(pc.lot_size), 0);
          if (alloc.lot_size < closedLots) {
            return NextResponse.json(
              { error: "Lot size cannot be less than already closed partial lots." },
              { status: 409 }
            );
          }
          const { error: taUpdErr } = await auth.supabase
            .from("trade_accounts")
            .update({
              lot_size: alloc.lot_size,
              remaining_lot_size:
                prev.status === "closed" && closedLots === 0
                  ? 0
                  : Math.max(0, alloc.lot_size - closedLots),
              initial_risk_amount: alloc.initial_risk_amount,
              usd_conversion_rate: rate,
              initial_risk_usd: alloc.initial_risk_amount * rate,
              risk_percent: riskPct,
              exceeds_account_limit: riskPct > Number(acc.max_risk_per_trade),
            })
            .eq("id", prev.id);
          if (taUpdErr) {
            return NextResponse.json({ error: taUpdErr.message }, { status: 400 });
          }
        } else {
          const { error: taInsErr } = await auth.supabase
            .from("trade_accounts")
            .insert({
              trade_id: id,
              account_id: alloc.account_id,
              user_id: auth.ctx.user.id,
              lot_size: alloc.lot_size,
              remaining_lot_size: alloc.lot_size,
              initial_risk_amount: alloc.initial_risk_amount,
              usd_conversion_rate: rate,
              initial_risk_usd: alloc.initial_risk_amount * rate,
              risk_percent: riskPct,
              exceeds_account_limit: riskPct > Number(acc.max_risk_per_trade),
              status: "open",
            });
          if (taInsErr) {
            return NextResponse.json({ error: taInsErr.message }, { status: 400 });
          }
        }
      }

      const updated = await fetchSingleTrade(auth.supabase, auth.ctx.user.id, id);
      return NextResponse.json({ trade: updated });
    }

    // Default / Close Full or Edit Close Details
    if (existing.closed_at && !isEditableAtTime(existing.close_lock_at, serverNow)) {
      return NextResponse.json(
        { error: "Close data is locked and read-only." },
        { status: 423 }
      );
    }

    const parsed = tradeFullCloseSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid close details" },
        { status: 400 }
      );
    }

    const closeInput = parsed.data;
    const closedAt = new Date(closeInput.closed_at);
    const openedAt = new Date(existing.opened_at);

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
    if (!isEditableAtTime(computeTradeLockAt(closedAt).toISOString(), serverNow)) {
      return NextResponse.json(
        { error: "Cannot set closing time into an already locked period." },
        { status: 423 }
      );
    }

    // If partial closes exist, close remaining lots via final partial close entries
    if (existing.partial_closes.length > 0) {
      const openTas = existing.trade_accounts.filter(
        (ta) => Number(ta.remaining_lot_size) > 0
      );
      if (openTas.length > 0) {
        const pnlByTa = new Map(
          closeInput.account_pnls.map((p) => [p.trade_account_id, p.net_pnl_amount])
        );
        const partialRows = openTas.map((ta) => {
          const pnl = pnlByTa.get(ta.id);
          if (pnl === undefined) {
            throw new Error("Missing net P&L for remaining open account lots");
          }
          return {
            trade_id: id,
            trade_account_id: ta.id,
            user_id: auth.ctx.user.id,
            closed_at: closedAt.toISOString(),
            closed_date_dhaka: "2000-01-01",
            exit_price: closeInput.exit_price,
            lot_size: Number(ta.remaining_lot_size),
            net_pnl_amount: pnl,
            net_pnl_usd: pnl * Number(ta.usd_conversion_rate),
            close_lock_at: computeTradeLockAt(closedAt).toISOString(),
          };
        });

        const { error: pcErr } = await auth.supabase
          .from("trade_partial_closes")
          .insert(partialRows);
        if (pcErr) {
          return NextResponse.json({ error: pcErr.message }, { status: 400 });
        }
      }

      await auth.supabase
        .from("trades")
        .update({
          mistake_tags: closeInput.mistake_tags,
          exit_notes: closeInput.exit_notes || null,
        })
        .eq("id", id);
    } else {
      // Standard full close across all accounts
      const { error: tradeCloseErr } = await auth.supabase
        .from("trades")
        .update({
          closed_at: closedAt.toISOString(),
          exit_price: closeInput.exit_price,
          mistake_tags: closeInput.mistake_tags,
          exit_notes: closeInput.exit_notes || null,
          status: "closed",
        })
        .eq("id", id);

      if (tradeCloseErr) {
        return NextResponse.json(
          { error: tradeCloseErr.message },
          { status: 423 }
        );
      }

      const pnlByTa = new Map(
        closeInput.account_pnls.map((p) => [p.trade_account_id, p.net_pnl_amount])
      );

      for (const ta of existing.trade_accounts) {
        const pnl = pnlByTa.get(ta.id);
        if (pnl === undefined) {
          return NextResponse.json(
            { error: "Enter net profit or loss for every account." },
            { status: 400 }
          );
        }
        const { error: taCloseErr } = await auth.supabase
          .from("trade_accounts")
          .update({
            remaining_lot_size: 0,
            net_pnl_amount: pnl,
            status: "closed",
            closed_at: closedAt.toISOString(),
          })
          .eq("id", ta.id);

        if (taCloseErr) {
          return NextResponse.json({ error: taCloseErr.message }, { status: 400 });
        }
      }
    }

    await auth.supabase
      .from("trade_drafts")
      .delete()
      .eq("user_id", auth.ctx.user.id)
      .eq("trade_id", id);

    const updated = await fetchSingleTrade(auth.supabase, auth.ctx.user.id, id);
    return NextResponse.json({ trade: updated });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to update trade";
    return NextResponse.json({ error: msg }, { status: 400 });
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
  const existing = await fetchSingleTrade(auth.supabase, auth.ctx.user.id, id);
  if (!existing) {
    return NextResponse.json({ error: "Trade not found" }, { status: 404 });
  }

  const serverNow = new Date();
  if (!isEditableAtTime(existing.entry_lock_at, serverNow)) {
    return NextResponse.json(
      { error: "Trade entry is locked and cannot be deleted." },
      { status: 423 }
    );
  }
  if (existing.closed_at && !isEditableAtTime(existing.close_lock_at, serverNow)) {
    return NextResponse.json(
      { error: "Trade close is locked and cannot be deleted." },
      { status: 423 }
    );
  }
  if (
    existing.partial_closes.some(
      (pc) => !isEditableAtTime(pc.close_lock_at, serverNow)
    )
  ) {
    return NextResponse.json(
      { error: "Locked partial closes prevent deleting this trade." },
      { status: 423 }
    );
  }

  const { error } = await auth.supabase
    .from("trades")
    .delete()
    .eq("id", id)
    .eq("user_id", auth.ctx.user.id);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 423 });
  }

  // Remove any private chart files in storage
  const storagePaths = existing.charts
    .filter((c) => c.source_type === "storage_image" && c.storage_path)
    .map((c) => c.storage_path as string);
  if (storagePaths.length > 0) {
    await auth.supabase.storage.from("trade-charts").remove(storagePaths);
  }

  return NextResponse.json({ ok: true });
}
