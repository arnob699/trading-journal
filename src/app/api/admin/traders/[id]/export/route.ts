import { NextResponse } from "next/server";
import { requireAdminApiSession } from "@/lib/auth/admin";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  buildScreenshotsZipBuffer,
  buildTradesCsv,
  buildTraderXlsxBuffer,
  type TraderExportBundle,
} from "@/lib/admin/exports";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdminApiSession();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const { id } = await context.params;
  const { searchParams } = new URL(request.url);
  const format = searchParams.get("format") ?? "xlsx";
  const fromDate = searchParams.get("from") || "";
  const toDate = searchParams.get("to") || "";

  if (!["xlsx", "csv", "zip"].includes(format)) {
    return NextResponse.json({ error: "Invalid format" }, { status: 400 });
  }

  const admin = createAdminClient();
  const { data: profile } = await admin
    .from("profiles")
    .select("username")
    .eq("id", id)
    .maybeSingle();

  if (!profile) {
    return NextResponse.json({ error: "Trader not found" }, { status: 404 });
  }

  let tradesQ = admin
    .from("trades")
    .select("*")
    .eq("user_id", id)
    .order("opened_at", { ascending: false });
  if (fromDate) tradesQ = tradesQ.gte("opened_date_dhaka", fromDate);
  if (toDate) tradesQ = tradesQ.lte("opened_date_dhaka", toDate);

  let fbQ = admin
    .from("daily_feedback")
    .select("*")
    .eq("user_id", id)
    .order("feedback_date", { ascending: false });
  if (fromDate) fbQ = fbQ.gte("feedback_date", fromDate);
  if (toDate) fbQ = fbQ.lte("feedback_date", toDate);

  let flagQ = admin
    .from("discipline_flags")
    .select("*")
    .eq("user_id", id)
    .order("flag_date", { ascending: false });
  if (fromDate) flagQ = flagQ.gte("flag_date", fromDate);
  if (toDate) flagQ = flagQ.lte("flag_date", toDate);

  const [accountsRes, tradesRes, fbRes, flagsRes] = await Promise.all([
    admin.from("accounts").select("*").eq("user_id", id),
    tradesQ,
    fbQ,
    flagQ,
  ]);

  const trades = tradesRes.data ?? [];
  const tradeIds = trades.map((t) => t.id);

  const chartsRes =
    tradeIds.length > 0
      ? await admin.from("trade_charts").select("*").in("trade_id", tradeIds)
      : { data: [] };

  const bundle: TraderExportBundle = {
    username: profile.username,
    accounts: accountsRes.data ?? [],
    trades,
    feedback: fbRes.data ?? [],
    flags: flagsRes.data ?? [],
    charts: chartsRes.data ?? [],
  };

  await admin.from("admin_audit_logs").insert({
    admin_id: auth.ctx.user.id,
    action: `export_${format}`,
    target_user_id: id,
    target_table: "trades",
    reason: `Admin export (${format.toUpperCase()}) range ${fromDate || "start"}..${
      toDate || "end"
    }`,
  });

  const safeUser = profile.username.replace(/[^a-zA-Z0-9_-]/g, "_");
  const dateSuffix = `${fromDate || "all"}_${toDate || "all"}`;

  if (format === "csv") {
    const csv = buildTradesCsv(bundle);
    return new NextResponse(csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${safeUser}_trades_${dateSuffix}.csv"`,
      },
    });
  }

  if (format === "xlsx") {
    const xlsxBytes = await buildTraderXlsxBuffer(bundle);
    return new NextResponse(Buffer.from(xlsxBytes), {
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${safeUser}_journal_${dateSuffix}.xlsx"`,
      },
    });
  }

  const zipBytes = await buildScreenshotsZipBuffer(admin, bundle);
  return new NextResponse(Buffer.from(zipBytes), {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="${safeUser}_screenshots_${dateSuffix}.zip"`,
    },
  });
}
