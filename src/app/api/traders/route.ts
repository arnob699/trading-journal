import { NextResponse } from "next/server";
import { requireApiSession } from "@/lib/auth/session";

export async function GET(request: Request) {
  const auth = await requireApiSession();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const { searchParams } = new URL(request.url);
  const query = searchParams.get("q") ?? "";

  const { data, error } = await auth.supabase.rpc("search_public_traders", {
    p_query: query,
  });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  return NextResponse.json({ traders: data ?? [] });
}
