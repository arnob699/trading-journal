import { NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { requireApiSession } from "@/lib/auth/session";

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
    if (!(file instanceof File)) {
      return NextResponse.json({ error: "Image file required" }, { status: 400 });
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

    const ext =
      file.type === "image/png"
        ? "png"
        : file.type === "image/webp"
        ? "webp"
        : file.type === "image/gif"
        ? "gif"
        : "jpg";

    const storagePath = `${auth.ctx.user.id}/${randomUUID()}.${ext}`;
    const bytes = await file.arrayBuffer();

    const { error } = await auth.supabase.storage
      .from("chat-images")
      .upload(storagePath, bytes, {
        contentType: file.type,
        upsert: false,
      });

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    const { data: signed } = await auth.supabase.storage
      .from("chat-images")
      .createSignedUrl(storagePath, 120);

    return NextResponse.json({
      storage_path: storagePath,
      signed_url: signed?.signedUrl ?? null,
    });
  } catch {
    return NextResponse.json({ error: "Upload failed" }, { status: 400 });
  }
}
