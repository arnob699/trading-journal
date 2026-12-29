import { NextResponse } from "next/server";
import { requireApiSession } from "@/lib/auth/session";
import {
  getActiveFeedbackWindow,
  isFeedbackWindowOpenForDate,
} from "@/lib/feedback/window";
import { dailyFeedbackInputSchema } from "@/lib/validation/feedback";

export async function GET() {
  const auth = await requireApiSession();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const [{ data: feedback }, { data: flags }, { data: streak }] =
    await Promise.all([
      auth.supabase
        .from("daily_feedback")
        .select("*")
        .eq("user_id", auth.ctx.user.id)
        .order("feedback_date", { ascending: false })
        .limit(60),
      auth.supabase
        .from("discipline_flags")
        .select("*")
        .eq("user_id", auth.ctx.user.id)
        .order("flag_date", { ascending: false })
        .limit(60),
      auth.supabase
        .from("login_streaks")
        .select("*")
        .eq("user_id", auth.ctx.user.id)
        .maybeSingle(),
    ]);

  return NextResponse.json({
    window: getActiveFeedbackWindow(new Date()),
    feedback: feedback ?? [],
    flags: flags ?? [],
    streak: streak ?? null,
  });
}

export async function POST(request: Request) {
  const auth = await requireApiSession();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  try {
    const body = await request.json();
    const parsed = dailyFeedbackInputSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid feedback input" },
        { status: 400 }
      );
    }

    const input = parsed.data;
    const serverNow = new Date();

    if (!isFeedbackWindowOpenForDate(input.feedback_date, serverNow)) {
      return NextResponse.json(
        {
          error:
            "Daily feedback can only be submitted or edited between 23:00 and 02:00 BST for that day.",
        },
        { status: 423 }
      );
    }

    if (input.submission_type === "no_trade") {
      const { count } = await auth.supabase
        .from("trades")
        .select("id", { count: "exact", head: true })
        .eq("user_id", auth.ctx.user.id)
        .eq("opened_date_dhaka", input.feedback_date);

      if ((count ?? 0) > 0) {
        return NextResponse.json(
          {
            error:
              "Cannot submit No Trade Today on a date when a trade was opened.",
          },
          { status: 409 }
        );
      }
    }

    const payload = {
      user_id: auth.ctx.user.id,
      feedback_date: input.feedback_date,
      submission_type: input.submission_type,
      followed_plan:
        input.submission_type === "full" ? input.followed_plan ?? null : null,
      followed_risk_management:
        input.submission_type === "full"
          ? input.followed_risk_management ?? null
          : null,
      mood: input.submission_type === "full" ? input.mood ?? null : null,
      what_went_well:
        input.submission_type === "full"
          ? input.what_went_well || null
          : null,
      mistakes:
        input.submission_type === "full" ? input.mistakes || null : null,
      lesson: input.submission_type === "full" ? input.lesson || null : null,
      plan_for_tomorrow:
        input.submission_type === "full"
          ? input.plan_for_tomorrow || null
          : null,
      no_trade_note:
        input.submission_type === "no_trade"
          ? input.no_trade_note || null
          : null,
      submitted_at: serverNow.toISOString(),
    };

    const { data: saved, error } = await auth.supabase
      .from("daily_feedback")
      .upsert(payload, { onConflict: "user_id,feedback_date" })
      .select("*")
      .single();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    const { data: streak } = await auth.supabase
      .from("login_streaks")
      .select("*")
      .eq("user_id", auth.ctx.user.id)
      .maybeSingle();

    return NextResponse.json({ feedback: saved, streak: streak ?? null });
  } catch {
    return NextResponse.json({ error: "Invalid request payload" }, { status: 400 });
  }
}
