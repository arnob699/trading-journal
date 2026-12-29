import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { toDhakaParts } from "@/lib/time/dhaka";

function isAuthorizedCron(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const auth = request.headers.get("authorization");
  return auth === `Bearer ${secret}`;
}

async function handleReminderCron(request: Request) {
  if (!isAuthorizedCron(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const explicitStage = searchParams.get("stage");
  const now = new Date();
  const dhakaHour = toDhakaParts(now).hour;

  const stage =
    explicitStage === "23_00" || explicitStage === "01_30"
      ? explicitStage
      : dhakaHour === 23
      ? "23_00"
      : "01_30";

  const admin = createAdminClient();
  const { data, error } = await admin.rpc("run_daily_feedback_reminders", {
    p_stage: stage,
    p_now: now.toISOString(),
  });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ ok: true, stage, created: data ?? 0 });
}

export async function GET(request: Request) {
  return handleReminderCron(request);
}

export async function POST(request: Request) {
  return handleReminderCron(request);
}
