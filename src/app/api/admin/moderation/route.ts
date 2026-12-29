import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminApiSession } from "@/lib/auth/admin";
import { createAdminClient } from "@/lib/supabase/admin";

const moderationActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.enum(["pin", "unpin"]),
    message_id: z.string().uuid(),
    reason: z.string().trim().min(1, "Reason is required").max(500),
  }),
  z.object({
    action: z.literal("mute"),
    target_user_id: z.string().uuid(),
    duration_hours: z.number().min(1).max(720),
    reason: z.string().trim().min(1, "Reason is required").max(500),
  }),
  z.object({
    action: z.literal("unmute"),
    target_user_id: z.string().uuid(),
    reason: z.string().trim().min(1, "Reason is required").max(500),
  }),
]);

export async function GET() {
  const auth = await requireAdminApiSession();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const admin = createAdminClient();
  const nowIso = new Date().toISOString();

  const [directRes, publicRes, reportsRes, profilesRes] = await Promise.all([
    admin
      .from("direct_messages")
      .select("*")
      .gt("expires_at", nowIso)
      .order("created_at", { ascending: false })
      .limit(150),
    admin
      .from("public_messages")
      .select("*")
      .gt("expires_at", nowIso)
      .order("created_at", { ascending: false })
      .limit(150),
    admin
      .from("message_reports")
      .select("*")
      .gt("expires_at", nowIso)
      .order("created_at", { ascending: false })
      .limit(100),
    admin.from("profiles").select("id, username, public_chat_muted_until, public_chat_mute_reason, is_banned"),
  ]);

  const userMap = new Map<string, string>();
  const mutedUsers: Array<{
    id: string;
    username: string;
    public_chat_muted_until: string;
    public_chat_mute_reason: string | null;
  }> = [];

  for (const p of profilesRes.data ?? []) {
    userMap.set(p.id, p.username);
    if (
      p.public_chat_muted_until &&
      new Date(p.public_chat_muted_until).getTime() > Date.now()
    ) {
      mutedUsers.push({
        id: p.id,
        username: p.username,
        public_chat_muted_until: p.public_chat_muted_until,
        public_chat_mute_reason: p.public_chat_mute_reason ?? null,
      });
    }
  }

  const imgPaths = Array.from(
    new Set(
      [
        ...(directRes.data ?? []).map((m) => m.image_storage_path),
        ...(publicRes.data ?? []).map((m) => m.image_storage_path),
      ].filter((p): p is string => Boolean(p))
    )
  );

  const signedMap = new Map<string, string>();
  if (imgPaths.length > 0) {
    const { data: signed } = await admin.storage
      .from("chat-images")
      .createSignedUrls(imgPaths, 180);
    for (const item of signed ?? []) {
      if (item.path && item.signedUrl) signedMap.set(item.path, item.signedUrl);
    }
  }

  return NextResponse.json({
    directMessages: (directRes.data ?? []).map((m) => ({
      ...m,
      sender_username: userMap.get(m.sender_id) ?? "unknown",
      recipient_username: userMap.get(m.recipient_id) ?? "unknown",
      image_url: m.image_storage_path
        ? signedMap.get(m.image_storage_path) ?? null
        : null,
    })),
    publicMessages: (publicRes.data ?? []).map((m) => ({
      ...m,
      username: userMap.get(m.user_id) ?? "unknown",
      image_url: m.image_storage_path
        ? signedMap.get(m.image_storage_path) ?? null
        : null,
    })),
    reports: (reportsRes.data ?? []).map((r) => ({
      ...r,
      reporter_username: userMap.get(r.reporter_id) ?? "unknown",
      reported_username: userMap.get(r.reported_user_id) ?? "unknown",
    })),
    mutedUsers,
  });
}

export async function POST(request: Request) {
  const auth = await requireAdminApiSession();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  try {
    const body = await request.json();
    const parsed = moderationActionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid moderation input" },
        { status: 400 }
      );
    }

    const admin = createAdminClient();
    const input = parsed.data;

    if (input.action === "pin" || input.action === "unpin") {
      const { data, error } = await admin.rpc("admin_pin_public_message", {
        p_admin_id: auth.ctx.user.id,
        p_message_id: input.message_id,
        p_pinned: input.action === "pin",
        p_reason: input.reason,
      });

      if (error) {
        return NextResponse.json({ error: error.message }, { status: 400 });
      }
      return NextResponse.json({ ok: true, message: data });
    }

    if (input.action === "mute" || input.action === "unmute") {
      const mutedUntil =
        input.action === "mute"
          ? new Date(
              Date.now() + input.duration_hours * 60 * 60 * 1000
            ).toISOString()
          : null;

      const { error } = await admin.rpc("admin_mute_public_chat", {
        p_admin_id: auth.ctx.user.id,
        p_target_user_id: input.target_user_id,
        p_muted_until: mutedUntil,
        p_reason: input.reason,
      });

      if (error) {
        return NextResponse.json({ error: error.message }, { status: 400 });
      }

      return NextResponse.json({ ok: true, mutedUntil });
    }

    return NextResponse.json({ error: "Unsupported moderation action" }, { status: 400 });
  } catch {
    return NextResponse.json({ error: "Invalid request payload" }, { status: 400 });
  }
}
