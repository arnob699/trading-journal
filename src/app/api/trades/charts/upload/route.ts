import { NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { requireApiSession } from "@/lib/auth/session";
import { isEditableAtTime } from "@/lib/trades/calculations";

const ALLOWED_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
]);
const MAX_BYTES = 5 * 1024 * 1024;

export async function POST(request: Request) {
  const auth = await requireApiSession();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  try {
    const formData = await request.formData();
    const file = formData.get("file");
    const tradeId = formData.get("tradeId")?.toString() || null;
    const phase = formData.get("phase")?.toString() === "close" ? "close" : "open";

    if (!(file instanceof File)) {
      return NextResponse.json({ error: "Image file is required" }, { status: 400 });
    }
    if (!ALLOWED_TYPES.has(file.type)) {
      return NextResponse.json(
        { error: "Only PNG, JPG, WEBP, or GIF images are allowed" },
        { status: 400 }
      );
    }
    if (file.size > MAX_BYTES) {
      return NextResponse.json(
        { error: "Image must be 5 MB or smaller" },
        { status: 400 }
      );
    }

    if (tradeId) {
      const { data: trade } = await auth.supabase
        .from("trades")
        .select("id, entry_lock_at, close_lock_at")
        .eq("id", tradeId)
        .eq("user_id", auth.ctx.user.id)
        .maybeSingle();

      if (!trade) {
        return NextResponse.json({ error: "Trade not found" }, { status: 404 });
      }
      const lockAt = phase === "open" ? trade.entry_lock_at : trade.close_lock_at;
      if (lockAt && !isEditableAtTime(lockAt)) {
        return NextResponse.json(
          { error: `Cannot upload ${phase} chart after edit lock deadline` },
          { status: 423 }
        );
      }
    }

    const ext =
      file.type === "image/png"
        ? "png"
        : file.type === "image/webp"
        ? "webp"
        : file.type === "image/gif"
        ? "gif"
        : "jpg";

    const folder = tradeId ?? "drafts";
    const storagePath = `${auth.ctx.user.id}/${folder}/${randomUUID()}.${ext}`;
    const arrayBuffer = await file.arrayBuffer();

    const { error: uploadError } = await auth.supabase.storage
      .from("trade-charts")
      .upload(storagePath, arrayBuffer, {
        contentType: file.type,
        upsert: false,
      });

    if (uploadError) {
      return NextResponse.json({ error: uploadError.message }, { status: 400 });
    }

    const { data: signed } = await auth.supabase.storage
      .from("trade-charts")
      .createSignedUrl(storagePath, 300);

    return NextResponse.json({
      storage_path: storagePath,
      signed_url: signed?.signedUrl ?? null,
    });
  } catch {
    return NextResponse.json({ error: "Upload failed" }, { status: 400 });
  }
}
