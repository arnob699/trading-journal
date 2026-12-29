import { NextResponse } from "next/server";
import { requireApiSession } from "@/lib/auth/session";
import { themePreferenceSchema } from "@/lib/validation/accounts";

export async function PATCH(request: Request) {
  const auth = await requireApiSession();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  try {
    const body = await request.json();
    const parsed = themePreferenceSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid theme value" }, { status: 400 });
    }

    const { error } = await auth.supabase
      .from("profiles")
      .update({ theme_preference: parsed.data.theme_preference })
      .eq("id", auth.ctx.user.id);

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    const res = NextResponse.json({
      theme_preference: parsed.data.theme_preference,
    });
    res.cookies.set("ledger_theme", parsed.data.theme_preference, {
      path: "/",
      maxAge: 60 * 60 * 24 * 365,
      sameSite: "lax",
    });
    return res;
  } catch {
    return NextResponse.json({ error: "Invalid request payload" }, { status: 400 });
  }
}
