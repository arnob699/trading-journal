import { NextResponse } from "next/server";
import { requireAdminApiSession } from "@/lib/auth/admin";
import { createAdminClient } from "@/lib/supabase/admin";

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
    admin.from("profiles").select("id, username"),
  ]);

  const userMap = new Map<string, string>();
  for (const p of profilesRes.data ?? []) {
    userMap.set(p.id, p.username);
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
  });
}
