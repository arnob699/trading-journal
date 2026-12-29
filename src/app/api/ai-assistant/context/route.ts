import { NextResponse } from "next/server";
import { requireApiSession } from "@/lib/auth/session";

/**
 * Section 14 AI Assistant readiness endpoint.
 * Strictly accesses ONLY the currently authenticated user's own trading context.
 */
export async function GET() {
  const auth = await requireApiSession();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const { data, error } = await auth.supabase.rpc("get_trader_ai_context");
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ context: data });
}
