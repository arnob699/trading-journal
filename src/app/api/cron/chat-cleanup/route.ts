import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";

function isAuthorizedCron(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  return request.headers.get("authorization") === `Bearer ${secret}`;
}

async function runCleanup(request: Request) {
  if (!isAuthorizedCron(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const admin = createAdminClient();
  const { data, error } = await admin.rpc("run_chat_cleanup_job", {
    p_now: new Date().toISOString(),
  });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const result = (data ?? {}) as {
    deleted_reports?: number;
    deleted_direct?: number;
    deleted_public?: number;
    image_paths?: string[];
  };

  const imagePaths = Array.isArray(result.image_paths)
    ? result.image_paths.filter((p): p is string => typeof p === "string" && p.length > 0)
    : [];

  let removedImages = 0;
  if (imagePaths.length > 0) {
    const { data: removed, error: storageErr } = await admin.storage
      .from("chat-images")
      .remove(imagePaths);
    if (!storageErr && removed) {
      removedImages = removed.length;
    }
  }

  return NextResponse.json({
    ok: true,
    deleted_reports: result.deleted_reports ?? 0,
    deleted_direct: result.deleted_direct ?? 0,
    deleted_public: result.deleted_public ?? 0,
    removed_images: removedImages,
  });
}

export async function GET(request: Request) {
  return runCleanup(request);
}

export async function POST(request: Request) {
  return runCleanup(request);
}
