import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiSession } from "@/lib/auth/session";

const presenceSchema = z.object({
  appear_offline: z.boolean().optional(),
});

export async function POST(request: Request) {
  const auth = await requireApiSession();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  try {
    const body = await request.json().catch(() => ({}));
    const parsed = presenceSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid presence input" }, { status: 400 });
    }

    const { error } = await auth.supabase.rpc("update_my_presence", {
      p_appear_offline: parsed.data.appear_offline ?? null,
    });

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }
}
