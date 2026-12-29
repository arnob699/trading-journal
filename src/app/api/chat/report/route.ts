import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiSession } from "@/lib/auth/session";
import { createAdminClient } from "@/lib/supabase/admin";

const reportSchema = z.object({
  chat_type: z.enum(["direct", "public"]),
  message_id: z.string().uuid(),
  reason: z.string().trim().min(1, "Enter a reason for reporting").max(500),
});

export async function POST(request: Request) {
  const auth = await requireApiSession();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  try {
    const body = await request.json();
    const parsed = reportSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid report input" },
        { status: 400 }
      );
    }

    const uid = auth.ctx.user.id;
    const nowIso = new Date().toISOString();
    const admin = createAdminClient();

    if (parsed.data.chat_type === "direct") {
      const { data: msg } = await auth.supabase
        .from("direct_messages")
        .select("*")
        .eq("id", parsed.data.message_id)
        .gt("expires_at", nowIso)
        .maybeSingle();

      if (!msg || (msg.sender_id !== uid && msg.recipient_id !== uid)) {
        return NextResponse.json({ error: "Message not found" }, { status: 404 });
      }

      const reportedUserId =
        msg.sender_id === uid ? msg.recipient_id : msg.sender_id;

      const { error } = await admin.from("message_reports").insert({
        reporter_id: uid,
        chat_type: "direct",
        direct_message_id: msg.id,
        reported_user_id: reportedUserId,
        reason: parsed.data.reason,
        message_snapshot: msg.body || "[image]",
        expires_at: msg.expires_at,
      });

      if (error) {
        return NextResponse.json({ error: error.message }, { status: 400 });
      }
      return NextResponse.json({ ok: true }, { status: 201 });
    }

    const { data: pubMsg } = await auth.supabase
      .from("public_messages")
      .select("*")
      .eq("id", parsed.data.message_id)
      .gt("expires_at", nowIso)
      .maybeSingle();

    if (!pubMsg) {
      return NextResponse.json({ error: "Message not found" }, { status: 404 });
    }

    const { error } = await admin.from("message_reports").insert({
      reporter_id: uid,
      chat_type: "public",
      public_message_id: pubMsg.id,
      reported_user_id: pubMsg.user_id,
      reason: parsed.data.reason,
      message_snapshot: pubMsg.body || "[image]",
      expires_at: pubMsg.expires_at,
    });

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    return NextResponse.json({ ok: true }, { status: 201 });
  } catch {
    return NextResponse.json({ error: "Invalid request payload" }, { status: 400 });
  }
}
