import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiSession } from "@/lib/auth/session";
import { createAdminClient } from "@/lib/supabase/admin";
import type { PublicChatMessageItem } from "@/lib/types/database";

const postPublicSchema = z
  .object({
    body: z.string().trim().max(1500).nullable().optional(),
    image_storage_path: z.string().trim().nullable().optional(),
    reply_to_id: z.string().uuid().nullable().optional(),
  })
  .refine(
    (d) => Boolean(d.body && d.body.length > 0) || Boolean(d.image_storage_path),
    { message: "Message text or image is required" }
  );

export async function GET() {
  const auth = await requireApiSession();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const [{ data: feedRaw, error }, { data: blocks }] = await Promise.all([
    auth.supabase.rpc("get_public_chat_feed", { p_limit: 150 }),
    auth.supabase
      .from("user_blocks")
      .select("blocked_id")
      .eq("blocker_id", auth.ctx.user.id),
  ]);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  const messages = (Array.isArray(feedRaw) ? feedRaw : []) as PublicChatMessageItem[];

  const imgPaths = Array.from(
    new Set(
      messages
        .map((m) => m.image_storage_path)
        .filter((p): p is string => Boolean(p))
    )
  );

  const signedMap = new Map<string, string>();
  if (imgPaths.length > 0) {
    const admin = createAdminClient();
    const { data: signed } = await admin.storage
      .from("chat-images")
      .createSignedUrls(imgPaths, 120);
    for (const item of signed ?? []) {
      if (item.path && item.signedUrl) signedMap.set(item.path, item.signedUrl);
    }
  }

  const mutedUntil = auth.ctx.profile.public_chat_muted_until ?? null;
  const isMuted =
    Boolean(mutedUntil) && new Date(mutedUntil as string).getTime() > Date.now();

  return NextResponse.json({
    messages: messages.map((m) => ({
      ...m,
      image_url: m.image_storage_path
        ? signedMap.get(m.image_storage_path) ?? null
        : null,
    })),
    mutedUntil: isMuted ? mutedUntil : null,
    muteReason: isMuted ? auth.ctx.profile.public_chat_mute_reason ?? null : null,
    blockedIds: (blocks ?? []).map((b) => b.blocked_id as string),
  });
}

export async function POST(request: Request) {
  const auth = await requireApiSession();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const uid = auth.ctx.user.id;
  const mutedUntil = auth.ctx.profile.public_chat_muted_until;
  if (mutedUntil && new Date(mutedUntil).getTime() > Date.now()) {
    return NextResponse.json(
      {
        error: `You are muted in public chat until ${mutedUntil}.`,
      },
      { status: 403 }
    );
  }

  try {
    const raw = await request.json();
    const parsed = postPublicSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid message" },
        { status: 400 }
      );
    }

    const { body, image_storage_path, reply_to_id } = parsed.data;

    if (image_storage_path && !image_storage_path.startsWith(`${uid}/`)) {
      return NextResponse.json(
        { error: "Invalid image ownership" },
        { status: 403 }
      );
    }

    // Server-side burst rate limit check (also enforced in Postgres trigger)
    const fifteenSecAgo = new Date(Date.now() - 15 * 1000).toISOString();
    const { count: recentCount } = await auth.supabase
      .from("public_messages")
      .select("id", { count: "exact", head: true })
      .eq("user_id", uid)
      .gt("created_at", fifteenSecAgo);

    if ((recentCount ?? 0) >= 5) {
      return NextResponse.json(
        {
          error: "Rate limit exceeded: please wait a few seconds before sending again.",
        },
        { status: 429 }
      );
    }

    const expiresAt = new Date(
      Date.now() + 7 * 24 * 60 * 60 * 1000
    ).toISOString();

    const { data: inserted, error } = await auth.supabase
      .from("public_messages")
      .insert({
        user_id: uid,
        reply_to_id: reply_to_id ?? null,
        body: body || null,
        image_storage_path: image_storage_path || null,
        expires_at: expiresAt,
      })
      .select("id")
      .single();

    if (error || !inserted) {
      const msg = error?.message ?? "Failed to post message";
      const status = msg.toLowerCase().includes("rate limit")
        ? 429
        : msg.toLowerCase().includes("muted") || msg.toLowerCase().includes("banned")
        ? 403
        : 400;
      return NextResponse.json({ error: msg }, { status });
    }

    return NextResponse.json({ id: inserted.id }, { status: 201 });
  } catch {
    return NextResponse.json({ error: "Invalid request payload" }, { status: 400 });
  }
}
