import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminApiSession } from "@/lib/auth/admin";
import { createAdminClient } from "@/lib/supabase/admin";

const banSchema = z.object({
  action: z.enum(["ban", "unban"]),
  reason: z.string().trim().min(1, "Reason is required").max(500),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdminApiSession();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const { id } = await context.params;

  try {
    const body = await request.json();
    const parsed = banSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid input" },
        { status: 400 }
      );
    }

    const admin = createAdminClient();
    const rpcName =
      parsed.data.action === "ban" ? "admin_ban_trader" : "admin_unban_trader";

    const { error: rpcErr } = await admin.rpc(rpcName, {
      p_admin_id: auth.ctx.user.id,
      p_target_user_id: id,
      p_reason: parsed.data.reason,
    });

    if (rpcErr) {
      return NextResponse.json({ error: rpcErr.message }, { status: 400 });
    }

    // Also update Supabase Auth ban_duration so new logins / token refreshes fail immediately
    await admin.auth.admin.updateUserById(id, {
      ban_duration: parsed.data.action === "ban" ? "876000h" : "none",
    });

    return NextResponse.json({ ok: true, action: parsed.data.action });
  } catch {
    return NextResponse.json({ error: "Invalid request payload" }, { status: 400 });
  }
}
