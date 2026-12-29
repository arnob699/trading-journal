import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { loginSchema } from "@/lib/validation/accounts";

export async function POST(request: Request) {
  if (!isSupabaseConfigured()) {
    return NextResponse.json(
      { error: "Supabase is not configured yet." },
      { status: 503 }
    );
  }

  try {
    const body = await request.json();
    const parsed = loginSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid credentials" },
        { status: 400 }
      );
    }

    const supabase = await createClient();
    const { data, error } = await supabase.auth.signInWithPassword({
      email: parsed.data.email,
      password: parsed.data.password,
    });

    if (error || !data.user) {
      return NextResponse.json(
        { error: error?.message ?? "Invalid email or password" },
        { status: 401 }
      );
    }

    const { data: profile } = await supabase
      .from("profiles")
      .select("is_banned, ban_reason, theme_preference")
      .eq("id", data.user.id)
      .maybeSingle();

    if (profile?.is_banned) {
      await supabase.auth.signOut();
      return NextResponse.json(
        {
          error: profile.ban_reason
            ? `Account banned: ${profile.ban_reason}`
            : "Your account has been banned by an administrator.",
        },
        { status: 403 }
      );
    }

    const res = NextResponse.json({ ok: true });
    if (profile?.theme_preference) {
      res.cookies.set("ledger_theme", profile.theme_preference, {
        path: "/",
        maxAge: 60 * 60 * 24 * 365,
        sameSite: "lax",
      });
    }
    return res;
  } catch {
    return NextResponse.json({ error: "Invalid request payload" }, { status: 400 });
  }
}
