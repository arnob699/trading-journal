import { NextResponse } from "next/server";
import { createClient as createPlainSupabaseClient } from "@supabase/supabase-js";
import { requireApiSession } from "@/lib/auth/session";
import { createAdminClient } from "@/lib/supabase/admin";
import { getSupabasePublicEnv } from "@/lib/supabase/env";
import { breachAccountSchema } from "@/lib/validation/accounts";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiSession();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const { id } = await context.params;

  try {
    const body = await request.json();
    const parsed = breachAccountSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Password is required" },
        { status: 400 }
      );
    }

    // Verify account exists and belongs to the user before verifying password
    const { data: existing, error: fetchError } = await auth.supabase
      .from("accounts")
      .select("id, is_breached")
      .eq("id", id)
      .eq("user_id", auth.ctx.user.id)
      .maybeSingle();

    if (fetchError || !existing) {
      return NextResponse.json({ error: "Account not found" }, { status: 404 });
    }
    if (existing.is_breached) {
      return NextResponse.json(
        { error: "This account is already permanently breached." },
        { status: 409 }
      );
    }

    // Re-authenticate user password with a non-persisted Supabase client
    const { url, anonKey } = getSupabasePublicEnv();
    const verifyClient = createPlainSupabaseClient(url, anonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const { data: verifyData, error: verifyError } =
      await verifyClient.auth.signInWithPassword({
        email: auth.ctx.user.email,
        password: parsed.data.password,
      });

    if (verifyError || verifyData.user?.id !== auth.ctx.user.id) {
      return NextResponse.json(
        { error: "Incorrect password. Account was not marked as breached." },
        { status: 401 }
      );
    }

    // Mark permanently breached via server-only RPC
    const adminClient = createAdminClient();
    const { data: breachedAccount, error: breachError } = await adminClient.rpc(
      "mark_account_breached_verified",
      {
        p_account_id: id,
        p_user_id: auth.ctx.user.id,
      }
    );

    if (breachError) {
      return NextResponse.json({ error: breachError.message }, { status: 400 });
    }

    return NextResponse.json({ account: breachedAccount });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to breach account";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
