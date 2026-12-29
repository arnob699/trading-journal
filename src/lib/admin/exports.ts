import ExcelJS from "exceljs";
import JSZip from "jszip";
import type { SupabaseClient } from "@supabase/supabase-js";

export interface TraderExportBundle {
  username: string;
  accounts: Array<Record<string, unknown>>;
  trades: Array<Record<string, unknown>>;
  feedback: Array<Record<string, unknown>>;
  flags: Array<Record<string, unknown>>;
  charts: Array<Record<string, unknown>>;
}

function escapeCsvCell(val: unknown): string {
  if (val === null || val === undefined) return "";
  const str = typeof val === "object" ? JSON.stringify(val) : String(val);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildTradesCsv(bundle: TraderExportBundle): string {
  const headers = [
    "id",
    "opened_at",
    "opened_date_dhaka",
    "closed_at",
    "closed_date_dhaka",
    "asset",
    "direction",
    "entry_price",
    "stop_loss",
    "take_profit",
    "exit_price",
    "status",
    "total_initial_risk_usd",
    "total_net_pnl_usd",
    "net_r",
    "result",
    "has_defined_edge",
    "is_rule_violation",
    "risk_followed",
    "risk_limit_exceeded",
    "emotion_tag",
    "mistake_tags",
    "exit_notes",
    "edited_by_admin",
    "admin_edit_reason",
  ];

  const lines = [headers.join(",")];
  for (const row of bundle.trades) {
    lines.push(
      headers
        .map((h) => escapeCsvCell(h === "id" ? row.id ?? row.trade_id : row[h]))
        .join(",")
    );
  }
  return lines.join("\r\n");
}

export async function buildTraderXlsxBuffer(
  bundle: TraderExportBundle
): Promise<Uint8Array> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "LEDGER.R Admin Export";
  workbook.created = new Date();

  const addSheet = (name: string, rows: Array<Record<string, unknown>>) => {
    const ws = workbook.addWorksheet(name);
    if (rows.length === 0) {
      ws.addRow(["No records in selected date range"]);
      return;
    }
    const keys = Object.keys(rows[0]);
    ws.columns = keys.map((k) => ({ header: k, key: k, width: 20 }));
    for (const r of rows) {
      const flat: Record<string, unknown> = {};
      for (const k of keys) {
        const val = r[k];
        flat[k] =
          val !== null && typeof val === "object" ? JSON.stringify(val) : val;
      }
      ws.addRow(flat);
    }
  };

  addSheet("Trades", bundle.trades);
  addSheet("Accounts", bundle.accounts);
  addSheet("Daily Feedback", bundle.feedback);
  addSheet("Discipline Flags", bundle.flags);
  addSheet("Charts", bundle.charts);

  const buf = await workbook.xlsx.writeBuffer();
  return new Uint8Array(buf as ArrayBuffer);
}

export async function buildScreenshotsZipBuffer(
  adminClient: SupabaseClient,
  bundle: TraderExportBundle
): Promise<Uint8Array> {
  const zip = new JSZip();
  const tvLinks: string[] = [];

  for (const chart of bundle.charts) {
    const tradeId = String(chart.trade_id ?? "unknown");
    const phase = String(chart.phase ?? "open");
    const sourceType = String(chart.source_type ?? "");
    const reason = chart.reason ? ` | Reason: ${String(chart.reason)}` : "";

    if (sourceType === "tradingview_link" && chart.tradingview_url) {
      tvLinks.push(
        `Trade ${tradeId} [${phase}]: ${String(chart.tradingview_url)}${reason}`
      );
      continue;
    }

    if (sourceType === "storage_image" && chart.storage_path) {
      const storagePath = String(chart.storage_path);
      const { data: blob } = await adminClient.storage
        .from("trade-charts")
        .download(storagePath);

      if (blob) {
        const arrayBuffer = await blob.arrayBuffer();
        const fileName = storagePath.split("/").pop() || `${chart.id}.png`;
        zip.file(`screenshots/${tradeId}_${phase}_${fileName}`, arrayBuffer);
      }
    }
  }

  zip.file(
    "tradingview-links.txt",
    tvLinks.length > 0
      ? tvLinks.join("\n")
      : "No TradingView links in selected date range.\n"
  );
  zip.file(
    "manifest.json",
    JSON.stringify(
      {
        username: bundle.username,
        exported_at: new Date().toISOString(),
        chart_count: bundle.charts.length,
        charts: bundle.charts,
      },
      null,
      2
    )
  );

  return zip.generateAsync({ type: "uint8array" });
}
