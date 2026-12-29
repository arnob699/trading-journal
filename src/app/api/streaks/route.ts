import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiSession } from "@/lib/auth/session";
import { toDhakaDateString } from "@/lib/time/dhaka";
import { computeEffectiveLoginStreak } from "@/lib/streaks/badges";

const postSchema = z.union([
  z.object({
    action: z.literal("claim").optional(),
  }),
  z.object({
    action: z.literal("select_frame"),
    frame_code: z.string().trim().nullable(),
  }),
]);

export async function GET() {
  const auth = await requireApiSession();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const uid = auth.ctx.user.id;
  const todayDhaka = toDhakaDateString();

  const [streakRes, claimsRes, badgesRes] = await Promise.all([
    auth.supabase
      .from("login_streaks")
      .select("*")
      .eq("user_id", uid)
      .maybeSingle(),
    auth.supabase
      .from("login_streak_claims")
      .select("id, claim_date, claimed_at")
      .eq("user_id", uid)
      .order("claim_date", { ascending: false })
      .limit(30),
    auth.supabase
      .from("user_badges")
      .select("*")
      .eq("user_id", uid)
      .order("threshold_days", { ascending: true }),
  ]);

  const raw = streakRes.data;
  const effective = computeEffectiveLoginStreak({
    storedCurrentStreak: raw?.current_streak ?? 0,
    storedLongestStreak: raw?.longest_streak ?? 0,
    lastClaimedDate: raw?.last_claimed_date ?? null,
    todayDhaka,
  });

  return NextResponse.json({
    todayDhaka,
    claimedToday: effective.claimedToday,
    loginStreak: {
      current: effective.effectiveCurrentStreak,
      longest: effective.longestStreak,
      lastClaimedDate: raw?.last_claimed_date ?? null,
    },
    feedbackStreak: {
      current: raw?.current_feedback_streak ?? 0,
      longest: raw?.longest_feedback_streak ?? 0,
    },
    claims: claimsRes.data ?? [],
    badges: badgesRes.data ?? [],
    activeFrameCode: auth.ctx.profile.active_frame_code ?? null,
  });
}

export async function POST(request: Request) {
  const auth = await requireApiSession();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  try {
    const rawBody = await request.json().catch(() => ({}));
    const parsed = postSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    }

    if ("action" in parsed.data && parsed.data.action === "select_frame") {
      const { data: frameCode, error } = await auth.supabase.rpc(
        "select_profile_frame",
        { p_frame_code: parsed.data.frame_code }
      );
      if (error) {
        return NextResponse.json({ error: error.message }, { status: 400 });
      }
      return NextResponse.json({ ok: true, activeFrameCode: frameCode ?? null });
    }

    const { data, error } = await auth.supabase.rpc("claim_login_streak");
    if (error) {
      const alreadyClaimed = error.message
        .toLowerCase()
        .includes("already claimed");
      return NextResponse.json(
        { error: error.message },
        { status: alreadyClaimed ? 409 : 400 }
      );
    }

    const { data: badges } = await auth.supabase
      .from("user_badges")
      .select("*")
      .eq("user_id", auth.ctx.user.id)
      .order("threshold_days", { ascending: true });

    return NextResponse.json(
      {
        ok: true,
        claim: data,
        badges: badges ?? [],
      },
      { status: 201 }
    );
  } catch {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }
}
