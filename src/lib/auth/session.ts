import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import type { Profile } from "@/lib/types/database";

export interface SessionContext {
  user: { id: string; email: string };
  profile: Profile;
}

export async function getOptionalSessionContext(): Promise<SessionContext | null> {
  if (!isSupabaseConfigured()) {
    return null;
  }

  const supabase = await createClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error || !user || !user.email) {
    return null;
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select("*")
    .eq("id", user.id)
    .maybeSingle();

  if (!profile) {
    return null;
  }

  if (profile.is_banned) {
    await supabase.auth.signOut();
    return null;
  }

  return {
    user: { id: user.id, email: user.email },
    profile: profile as Profile,
  };
}

export async function requireSessionContext(): Promise<SessionContext> {
  const ctx = await getOptionalSessionContext();
  if (!ctx) {
    redirect("/login");
  }
  return ctx;
}

export async function requireApiSession(): Promise<
  | { ok: true; ctx: SessionContext; supabase: Awaited<ReturnType<typeof createClient>> }
  | { ok: false; status: number; error: string }
> {
  if (!isSupabaseConfigured()) {
    return {
      ok: false,
      status: 503,
      error: "Supabase environment variables are not configured.",
    };
  }

  const supabase = await createClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error || !user || !user.email) {
    return { ok: false, status: 401, error: "Authentication required." };
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select("*")
    .eq("id", user.id)
    .maybeSingle();

  if (!profile) {
    return { ok: false, status: 403, error: "Trader profile not found." };
  }

  if (profile.is_banned) {
    await supabase.auth.signOut();
    return { ok: false, status: 403, error: "This account is banned." };
  }

  return {
    ok: true,
    ctx: { user: { id: user.id, email: user.email }, profile: profile as Profile },
    supabase,
  };
}
