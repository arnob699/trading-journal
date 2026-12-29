import { NextResponse } from "next/server";
import { requireApiSession } from "@/lib/auth/session";

export async function GET() {
  const auth = await requireApiSession();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const { data, error } = await auth.supabase
    .from("notifications")
    .select("*")
    .eq("user_id", auth.ctx.user.id)
    .order("created_at", { ascending: false })
    .limit(30);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  return NextResponse.json({ notifications: data ?? [] });
}

export async function PATCH(request: Request) {
  const auth = await requireApiSession();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  try {
    const body = await request.json();
    if (body.all === true) {
      await auth.supabase
        .from("notifications")
        .update({ is_read: true })
        .eq("user_id", auth.ctx.user.id)
        .eq("is_read", false);
      return NextResponse.json({ ok: true });
    }

    if (typeof body.id === "string") {
      await auth.supabase
        .from("notifications")
        .update({ is_read: true })
        .eq("id", body.id)
        .eq("user_id", auth.ctx.user.id);
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ error: "Missing notification id" }, { status: 400 });
  } catch {
    return NextResponse.json({ error: "Invalid request payload" }, { status: 400 });
  }
}
