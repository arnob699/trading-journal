import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiSession } from "@/lib/auth/session";
import { createAdminClient } from "@/lib/supabase/admin";

const sendDirectSchema = z
  .object({
    recipient_id: z.string().uuid(),
    body: z.string().trim().max(2000).nullable().optional(),
    image_storage_path: z.string().trim().nullable().optional(),
  })
  .refine(
    (d) => Boolean(d.body && d.body.length > 0) || Boolean(d.image_storage_path),
    { message: "Message text or image is required" }
  );

export async function GET(request: Request) {
  const auth = await requireApiSession();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const { searchParams } = new URL(request.url);
  const friendId = searchParams.get("friendId");
  if (!friendId) {
    return NextResponse.json({ error: "friendId is required" }, { status: 400 });
  }

  const uid = auth.ctx.user.id;
  const nowIso = new Date().toISOString();

  // Never return expired messages even before the hourly cleanup job runs
  const { data: messages, error } = await auth.supabase
    .from("direct_messages")
    .select("*")
    .or(
      `and(sender_id.eq.${uid},recipient_id.eq.${friendId}),and(sender_id.eq.${friendId},recipient_id.eq.${uid})`
    )
    .gt("expires_at", nowIso)
    .order("created_at", { ascending: true })
    .limit(200);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  // Mark incoming messages as read
  await auth.supabase
    .from("direct_messages")
    .update({ read_at: nowIso })
    .eq("sender_id", friendId)
    .eq("recipient_id", uid)
    .is("read_at", null)
    .gt("expires_at", nowIso);

  const imgPaths = (messages ?? [])
    .map((m) => m.image_storage_path)
    .filter((p): p is string => Boolean(p));

  const signedMap = new Map<string, string>();
  if (imgPaths.length > 0) {
    const { data: signed } = await auth.supabase.storage
      .from("chat-images")
      .createSignedUrls(imgPaths, 120);
    for (const item of signed ?? []) {
      if (item.path && item.signedUrl) signedMap.set(item.path, item.signedUrl);
    }
  }

  return NextResponse.json({
    messages: (messages ?? []).map((m) => ({
      ...m,
      image_url: m.image_storage_path
        ? signedMap.get(m.image_storage_path) ?? null
        : null,
    })),
  });
}

export async function POST(request: Request) {
  const auth = await requireApiSession();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  try {
    const body = await request.json();
    const parsed = sendDirectSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid message" },
        { status: 400 }
      );
    }

    const uid = auth.ctx.user.id;
    const { recipient_id, image_storage_path } = parsed.data;

    if (
      image_storage_path &&
      !image_storage_path.startsWith(`${uid}/`)
    ) {
      return NextResponse.json(
        { error: "Invalid image ownership" },
        { status: 403 }
      );
    }

    // Verify accepted friendship, no block, and recipient not banned
    const admin = createAdminClient();
    const [{ data: areFriends }, { data: isBlocked }, { data: recipient }] =
      await Promise.all([
        admin.rpc("are_friends", { p_a: uid, p_b: recipient_id }),
        admin.rpc("is_blocked_between", { p_a: uid, p_b: recipient_id }),
        admin
          .from("profiles")
          .select("is_banned")
          .eq("id", recipient_id)
          .maybeSingle(),
      ]);

    if (!recipient || recipient.is_banned) {
      return NextResponse.json(
        { error: "Recipient is unavailable." },
        { status: 404 }
      );
    }
    if (!areFriends || isBlocked) {
      return NextResponse.json(
        { error: "Only accepted, unblocked friends can exchange direct messages." },
        { status: 403 }
      );
    }

    const expiresAt = new Date(
      Date.now() + 7 * 24 * 60 * 60 * 1000
    ).toISOString();

    const { data: msg, error } = await auth.supabase
      .from("direct_messages")
      .insert({
        sender_id: uid,
        recipient_id,
        body: parsed.data.body || null,
        image_storage_path: image_storage_path || null,
        expires_at: expiresAt,
      })
      .select("*")
      .single();

    if (error || !msg) {
      return NextResponse.json(
        { error: error?.message ?? "Could not send message" },
        { status: 403 }
      );
    }

    let imageUrl: string | null = null;
    if (msg.image_storage_path) {
      const { data: signed } = await auth.supabase.storage
        .from("chat-images")
        .createSignedUrl(msg.image_storage_path, 120);
      imageUrl = signed?.signedUrl ?? null;
    }

    return NextResponse.json(
      { message: { ...msg, image_url: imageUrl } },
      { status: 201 }
    );
  } catch {
    return NextResponse.json({ error: "Invalid request payload" }, { status: 400 });
  }
}
