import { NextResponse } from "next/server";
import { requireApiSession } from "@/lib/auth/session";
import { createAdminClient } from "@/lib/supabase/admin";
import { sanitizePublicTraderOverview } from "@/lib/privacy/public-trader";

export async function GET(
  _request: Request,
  context: { params: Promise<{ username: string }> }
) {
  const auth = await requireApiSession();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const { username } = await context.params;
  const { data, error } = await auth.supabase.rpc(
    "get_public_trader_overview",
    { p_username: username }
  );

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }
  if (!data) {
    return NextResponse.json({ error: "Trader not found" }, { status: 404 });
  }

  const admin = createAdminClient();
  const overview = await sanitizePublicTraderOverview(
    data as Record<string, unknown>,
    async (storagePath) => {
      const { data: signed } = await admin.storage
        .from("trade-charts")
        .createSignedUrl(storagePath, 120);
      return signed?.signedUrl ?? null;
    }
  );

  return NextResponse.json({ overview });
}
