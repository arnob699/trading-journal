import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminApiSession } from "@/lib/auth/admin";
import { createAdminClient } from "@/lib/supabase/admin";

const editTradeSchema = z.object({
  trade_id: z.string().uuid(),
  reason: z.string().trim().min(1, "Reason is required").max(500),
  asset: z.string().trim().toUpperCase().optional(),
  direction: z.enum(["buy", "sell"]).optional(),
  entry_price: z.number().positive().optional(),
  exit_price: z.number().positive().nullable().optional(),
  net_pnl_by_ta: z
    .array(
      z.object({
        trade_account_id: z.string().uuid(),
        net_pnl_amount: z.number().finite(),
      })
    )
    .optional(),
});

const deleteRecordSchema = z.object({
  table: z.enum([
    "trades",
    "daily_feedback",
    "discipline_flags",
    "direct_messages",
    "public_messages",
  ]),
  record_id: z.string().uuid(),
  reason: z.string().trim().min(1, "Reason is required").max(500),
});

export async function PATCH(request: Request) {
  const auth = await requireAdminApiSession();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  try {
    const body = await request.json();
    const parsed = editTradeSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid edit payload" },
        { status: 400 }
      );
    }

    const admin = createAdminClient();
    const { data, error } = await admin.rpc("admin_edit_trade_record", {
      p_admin_id: auth.ctx.user.id,
      p_trade_id: parsed.data.trade_id,
      p_reason: parsed.data.reason,
      p_asset: parsed.data.asset ?? null,
      p_direction: parsed.data.direction ?? null,
      p_entry_price: parsed.data.entry_price ?? null,
      p_exit_price: parsed.data.exit_price ?? null,
      p_net_pnl_by_ta: parsed.data.net_pnl_by_ta ?? null,
    });

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    return NextResponse.json({ trade: data });
  } catch {
    return NextResponse.json({ error: "Invalid request payload" }, { status: 400 });
  }
}

export async function DELETE(request: Request) {
  const auth = await requireAdminApiSession();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  try {
    const body = await request.json();
    const parsed = deleteRecordSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid delete payload" },
        { status: 400 }
      );
    }

    const admin = createAdminClient();
    const { error } = await admin.rpc("admin_delete_record", {
      p_admin_id: auth.ctx.user.id,
      p_table: parsed.data.table,
      p_record_id: parsed.data.record_id,
      p_reason: parsed.data.reason,
    });

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "Invalid request payload" }, { status: 400 });
  }
}
