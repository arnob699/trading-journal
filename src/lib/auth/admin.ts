import { redirect } from "next/navigation";
import { requireApiSession, requireSessionContext } from "@/lib/auth/session";

export async function requireAdminSessionContext() {
  const ctx = await requireSessionContext();
  if (ctx.profile.role !== "admin") {
    redirect("/");
  }
  return ctx;
}

export async function requireAdminApiSession() {
  const auth = await requireApiSession();
  if (!auth.ok) return auth;

  if (auth.ctx.profile.role !== "admin") {
    return {
      ok: false as const,
      status: 403,
      error: "Administrator privileges required.",
    };
  }
  return auth;
}
