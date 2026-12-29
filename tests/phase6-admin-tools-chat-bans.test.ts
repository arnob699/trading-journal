import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "fs";
import path from "path";
import ExcelJS from "exceljs";
import JSZip from "jszip";

const mockGetUser = vi.fn();
const mockSignOut = vi.fn();
const mockFrom = vi.fn();
const mockRpc = vi.fn();

vi.mock("@/lib/supabase/env", () => ({
  isSupabaseConfigured: () => true,
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      getUser: mockGetUser,
      signOut: mockSignOut,
    },
    from: mockFrom,
    rpc: mockRpc,
    storage: {
      from: () => ({
        createSignedUrls: async () => ({ data: [] }),
        createSignedUrl: async () => ({ data: { signedUrl: "https://signed.example/img.png" } }),
      }),
    },
  }),
}));

const mockAdminRpc = vi.fn();
const mockAdminFrom = vi.fn();
const mockAdminUpdateUserById = vi.fn();
const mockAdminStorageRemove = vi.fn();
const mockAdminStorageDownload = vi.fn();

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    rpc: mockAdminRpc,
    from: mockAdminFrom,
    auth: {
      admin: {
        updateUserById: mockAdminUpdateUserById,
      },
    },
    storage: {
      from: () => ({
        remove: mockAdminStorageRemove,
        download: mockAdminStorageDownload,
      }),
    },
  }),
}));

import { requireApiSession } from "@/lib/auth/session";
import { requireAdminApiSession } from "@/lib/auth/admin";
import {
  buildScreenshotsZipBuffer,
  buildTradesCsv,
  buildTraderXlsxBuffer,
  type TraderExportBundle,
} from "@/lib/admin/exports";
import {
  buildWeeklyReviewSummary,
  calculatePositionSize,
  evaluateDailyLimitWarnings,
} from "@/lib/tools/calculations";
import { GET as directGet, POST as directPost } from "@/app/api/chat/direct/route";
import { POST as cronCleanupPost } from "@/app/api/cron/chat-cleanup/route";
import { PATCH as adminRecordsPatch } from "@/app/api/admin/records/route";
import { POST as adminBanPost } from "@/app/api/admin/traders/[id]/ban/route";

describe("Phase 6 Tools math: position size, daily limit warnings, weekly review", () => {
  it("computes position size across non-USD account currency and contract size", () => {
    // 10,000 EUR @ 1.10 USD/EUR, 1% risk = 100 EUR = 110 USD
    // Stop distance = 5, contract size = 100 -> 110 / 500 = 0.22 lots
    const res = calculatePositionSize({
      accountSize: 10000,
      usdConversionRate: 1.1,
      riskPercent: 1,
      stopDistance: 5,
      contractSize: 100,
    });

    expect(res.riskAmountAccount).toBe(100);
    expect(res.riskAmountUsd).toBe(110);
    expect(res.lotSize).toBe(0.22);
  });

  it("triggers non-blocking daily max trades and max loss R warnings at exact thresholds", () => {
    const reached = evaluateDailyLimitWarnings({
      tradesOpenedToday: 3,
      closedNetRToday: -2.5,
      maxTrades: 3,
      maxLossR: 2,
    });
    expect(reached.tradesReached).toBe(true);
    expect(reached.lossRReached).toBe(true);
    expect(reached.lostRToday).toBe(2.5);

    const safe = evaluateDailyLimitWarnings({
      tradesOpenedToday: 2,
      closedNetRToday: 1.5,
      maxTrades: 3,
      maxLossR: 2,
    });
    expect(safe.tradesReached).toBe(false);
    expect(safe.lossRReached).toBe(false);
    expect(safe.lostRToday).toBe(0);
  });

  it("builds Asia/Dhaka Mon-Sun weekly self-review summary accurately", () => {
    const summary = buildWeeklyReviewSummary(
      [
        "2026-12-21",
        "2026-12-22",
        "2026-12-23",
        "2026-12-24",
        "2026-12-25",
        "2026-12-26",
        "2026-12-27",
      ],
      [
        {
          id: "t1",
          user_id: "u1",
          asset: "XAUUSD",
          direction: "buy",
          opened_at: "2026-12-22T09:00:00Z",
          opened_date_dhaka: "2026-12-22",
          entry_price: 2620,
          stop_loss: 2610,
          take_profit: 2640,
          strategy_version_id: null,
          strategy_version: null,
          rule_checks: [],
          has_defined_edge: true,
          is_rule_violation: false,
          risk_followed: true,
          risk_limit_exceeded: false,
          emotion_tag: "Focused",
          status: "closed",
          closed_at: "2026-12-22T12:00:00Z",
          closed_date_dhaka: "2026-12-22",
          exit_price: 2640,
          mistake_tags: [],
          exit_notes: null,
          total_initial_risk_usd: 100,
          total_net_pnl_usd: 200,
          net_r: 2.0,
          result: "win",
          entry_lock_at: "2026-12-22T17:59:59Z",
          close_lock_at: "2026-12-22T17:59:59Z",
          edited_by_admin: false,
          admin_edit_reason: null,
          created_at: "2026-12-22T09:00:00Z",
          updated_at: "2026-12-22T12:00:00Z",
          trade_accounts: [],
          partial_closes: [],
          charts: [],
        },
        {
          id: "t2",
          user_id: "u1",
          asset: "NAS100",
          direction: "sell",
          opened_at: "2026-12-23T14:00:00Z",
          opened_date_dhaka: "2026-12-23",
          entry_price: 21500,
          stop_loss: 21550,
          take_profit: 21400,
          strategy_version_id: null,
          strategy_version: null,
          rule_checks: [],
          has_defined_edge: false,
          is_rule_violation: true,
          risk_followed: false,
          risk_limit_exceeded: true,
          emotion_tag: "FOMO",
          status: "closed",
          closed_at: "2026-12-23T15:00:00Z",
          closed_date_dhaka: "2026-12-23",
          exit_price: 21550,
          mistake_tags: ["FOMO", "Over-risked"],
          exit_notes: null,
          total_initial_risk_usd: 100,
          total_net_pnl_usd: -100,
          net_r: -1.0,
          result: "loss",
          entry_lock_at: "2026-12-23T17:59:59Z",
          close_lock_at: "2026-12-23T17:59:59Z",
          edited_by_admin: false,
          admin_edit_reason: null,
          created_at: "2026-12-23T14:00:00Z",
          updated_at: "2026-12-23T15:00:00Z",
          trade_accounts: [],
          partial_closes: [],
          charts: [],
        },
      ],
      [
        {
          id: "fb1",
          user_id: "u1",
          feedback_date: "2026-12-22",
          submission_type: "full",
          followed_plan: true,
          followed_risk_management: true,
          mood: 4,
          what_went_well: "Patient entry",
          mistakes: null,
          lesson: "Stick to A+ setups",
          plan_for_tomorrow: "Follow morning plan",
          no_trade_note: null,
          submitted_at: "2026-12-22T17:30:00Z",
          updated_at: "2026-12-22T17:30:00Z",
        },
      ],
      [
        {
          id: "fl1",
          user_id: "u1",
          flag_date: "2026-12-23",
          message: "No daily feedback submitted during 23:00-02:00 Dhaka",
          created_at: "2026-12-23T20:05:00Z",
        },
      ]
    );

    expect(summary.totalClosedTrades).toBe(2);
    expect(summary.netR).toBe(1);
    expect(summary.ruleCompliantCount).toBe(1);
    expect(summary.ruleViolationCount).toBe(1);
    expect(summary.ruleCompliantR).toBe(2);
    expect(summary.ruleViolationR).toBe(-1);
    expect(summary.riskNotFollowedCount).toBe(1);
    expect(summary.feedbackSubmittedCount).toBe(1);
    expect(summary.disciplineFlagsCount).toBe(1);
    expect(summary.bestAsset?.asset).toBe("XAUUSD");
    expect(summary.worstAsset?.asset).toBe("NAS100");
    expect(summary.topMistakes[0].tag).toBe("FOMO");
  });
});

describe("Phase 6 Exports (CSV, XLSX, Screenshots ZIP)", () => {
  const sampleBundle: TraderExportBundle = {
    username: "alpha_trader",
    accounts: [{ id: "acc-1", nickname: "FTMO 100k", size: 100000 }],
    trades: [
      {
        id: "tr-1",
        opened_at: "2026-12-28T08:00:00Z",
        opened_date_dhaka: "2026-12-28",
        closed_at: "2026-12-28T10:00:00Z",
        closed_date_dhaka: "2026-12-28",
        asset: "XAUUSD",
        direction: "buy",
        entry_price: 2630,
        stop_loss: 2620,
        take_profit: 2650,
        exit_price: 2650,
        status: "closed",
        total_initial_risk_usd: 500,
        total_net_pnl_usd: 1000,
        net_r: 2,
        result: "win",
        has_defined_edge: true,
        is_rule_violation: false,
        risk_followed: true,
        risk_limit_exceeded: false,
        emotion_tag: "Calm",
        mistake_tags: [],
        exit_notes: 'Clean "breakout", held target',
        edited_by_admin: true,
        admin_edit_reason: "Fixed typo in entry price",
      },
    ],
    feedback: [{ id: "fb-1", feedback_date: "2026-12-28", followed_plan: true }],
    flags: [],
    charts: [
      {
        id: "ch-1",
        trade_id: "tr-1",
        phase: "open",
        source_type: "storage_image",
        storage_path: "u1/tr-1/open.png",
        reason: "OB sweep",
      },
      {
        id: "ch-2",
        trade_id: "tr-1",
        phase: "close",
        source_type: "tradingview_link",
        tradingview_url: "https://www.tradingview.com/x/test123/",
        reason: "TP hit",
      },
    ],
  };

  it("formats RFC-4180 CSV with id and admin audit fields", () => {
    const csv = buildTradesCsv(sampleBundle);
    const lines = csv.split("\r\n");
    expect(lines[0].startsWith("id,opened_at,")).toBe(true);
    expect(lines[1]).toContain("tr-1,2026-12-28T08:00:00Z");
    expect(lines[1]).toContain('"Clean ""breakout"", held target"');
    expect(lines[1]).toContain("true,Fixed typo in entry price");
  });

  it("generates a readable Excel XLSX workbook with 5 expected worksheets", async () => {
    const bytes = await buildTraderXlsxBuffer(sampleBundle);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);

    const sheetNames = wb.worksheets.map((ws) => ws.name);
    expect(sheetNames).toEqual([
      "Trades",
      "Accounts",
      "Daily Feedback",
      "Discipline Flags",
      "Charts",
    ]);

    const tradesSheet = wb.getWorksheet("Trades");
    expect(tradesSheet?.rowCount).toBe(2);
    expect(tradesSheet?.getRow(2).getCell(1).value).toBe("tr-1");
  });

  it("packages screenshots ZIP with storage PNGs, tradingview-links.txt, and manifest.json", async () => {
    mockAdminStorageDownload.mockResolvedValueOnce({
      data: new Blob([new Uint8Array([137, 80, 78, 71])], { type: "image/png" }),
    });

    const fakeAdmin = {
      storage: {
        from: () => ({ download: mockAdminStorageDownload }),
      },
    } as never;

    const zipBytes = await buildScreenshotsZipBuffer(fakeAdmin, sampleBundle);
    const zip = await JSZip.loadAsync(zipBytes);

    expect(zip.file("screenshots/tr-1_open_open.png")).not.toBeNull();
    const tvTxt = await zip.file("tradingview-links.txt")?.async("string");
    expect(tvTxt).toContain("https://www.tradingview.com/x/test123/");
    const manifest = JSON.parse(
      (await zip.file("manifest.json")?.async("string")) ?? "{}"
    );
    expect(manifest.username).toBe("alpha_trader");
    expect(manifest.chart_count).toBe(2);
  });
});

describe("Phase 6 Banned session rejection & Admin authorization", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("signs out banned users and rejects API session with 403", async () => {
    mockGetUser.mockResolvedValue({
      data: { user: { id: "u-banned", email: "banned@example.com" } },
      error: null,
    });
    mockFrom.mockReturnValue({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({
            data: {
              id: "u-banned",
              username: "bad_actor",
              role: "trader",
              is_banned: true,
            },
          }),
        }),
      }),
    });

    const res = await requireApiSession();
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.status).toBe(403);
      expect(res.error).toContain("banned");
    }
    expect(mockSignOut).toHaveBeenCalledTimes(1);
  });

  it("blocks regular traders from admin API access with 403", async () => {
    mockGetUser.mockResolvedValue({
      data: { user: { id: "u-trader", email: "trader@example.com" } },
      error: null,
    });
    mockFrom.mockReturnValue({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({
            data: {
              id: "u-trader",
              username: "regular_fx",
              role: "trader",
              is_banned: false,
            },
          }),
        }),
      }),
    });

    const res = await requireAdminApiSession();
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.status).toBe(403);
    }
  });
});

describe("Phase 6 Friends-only DM gate, expiry filter, cleanup cron & admin overrides", () => {
  const adminProfile = {
    id: "11111111-1111-4111-8111-111111111111",
    username: "site_admin",
    role: "admin",
    is_banned: false,
  };

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.CRON_SECRET = "test-cron-secret";
  });

  it("rejects sending direct messages to non-friends with 403", async () => {
    mockGetUser.mockResolvedValue({
      data: { user: { id: "22222222-2222-4222-8222-222222222222", email: "a@example.com" } },
      error: null,
    });
    mockFrom.mockReturnValue({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({
            data: { id: "22222222-2222-4222-8222-222222222222", role: "trader", is_banned: false },
          }),
        }),
      }),
    });
    mockAdminRpc
      .mockResolvedValueOnce({ data: false }) // are_friends = false
      .mockResolvedValueOnce({ data: false }); // is_blocked_between = false
    mockAdminFrom.mockReturnValue({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({ data: { is_banned: false } }),
        }),
      }),
    });

    const req = new Request("http://localhost/api/chat/direct", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        recipient_id: "33333333-3333-4333-8333-333333333333",
        body: "Hello stranger",
      }),
    });

    const res = await directPost(req);
    expect(res.status).toBe(403);
  });

  it("filters direct messages strictly with gt(expires_at, now) even before cron cleanup", async () => {
    const gtSpy = vi.fn(() => ({
      order: () => ({
        limit: async () => ({ data: [], error: null }),
      }),
    }));

    mockGetUser.mockResolvedValue({
      data: { user: { id: "22222222-2222-4222-8222-222222222222", email: "a@example.com" } },
      error: null,
    });

    mockFrom.mockImplementation((table: string) => {
      if (table === "profiles") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { id: "22222222-2222-4222-8222-222222222222", role: "trader", is_banned: false },
              }),
            }),
          }),
        };
      }
      return {
        select: () => ({
          or: () => ({
            gt: gtSpy,
          }),
        }),
        update: () => ({
          eq: () => ({
            eq: () => ({
              is: () => ({
                gt: async () => ({ error: null }),
              }),
            }),
          }),
        }),
      };
    });

    const res = await directGet(
      new Request(
        "http://localhost/api/chat/direct?friendId=33333333-3333-4333-8333-333333333333"
      )
    );
    expect(res.status).toBe(200);
    expect(gtSpy).toHaveBeenCalledWith("expires_at", expect.any(String));
  });

  it("runs hourly chat cleanup cron and deletes expired Storage images", async () => {
    mockAdminRpc.mockResolvedValueOnce({
      data: {
        deleted_reports: 1,
        deleted_direct: 2,
        deleted_public: 0,
        image_paths: ["u1/expired.png"],
      },
      error: null,
    });
    mockAdminStorageRemove.mockResolvedValueOnce({
      data: [{ name: "u1/expired.png" }],
      error: null,
    });

    const unauthorizedRes = await cronCleanupPost(
      new Request("http://localhost/api/cron/chat-cleanup", { method: "POST" })
    );
    expect(unauthorizedRes.status).toBe(401);

    const okRes = await cronCleanupPost(
      new Request("http://localhost/api/cron/chat-cleanup", {
        method: "POST",
        headers: { Authorization: "Bearer test-cron-secret" },
      })
    );
    const json = await okRes.json();
    expect(okRes.status).toBe(200);
    expect(json.deleted_direct).toBe(2);
    expect(json.removed_images).toBe(1);
    expect(mockAdminStorageRemove).toHaveBeenCalledWith(["u1/expired.png"]);
  });

  it("audits admin trade override edits & enforces ban duration in Supabase Auth", async () => {
    mockGetUser.mockResolvedValue({
      data: { user: { id: adminProfile.id, email: "admin@example.com" } },
      error: null,
    });
    mockFrom.mockReturnValue({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({ data: adminProfile }),
        }),
      }),
    });

    const tradeId = "44444444-4444-4444-8444-444444444444";
    mockAdminRpc.mockResolvedValueOnce({
      data: { id: tradeId, edited_by_admin: true, admin_edit_reason: "Typo correction" },
      error: null,
    });

    const editRes = await adminRecordsPatch(
      new Request("http://localhost/api/admin/records", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          trade_id: tradeId,
          reason: "Typo correction",
          entry_price: 2635,
        }),
      })
    );
    expect(editRes.status).toBe(200);
    expect(mockAdminRpc).toHaveBeenCalledWith(
      "admin_edit_trade_record",
      expect.objectContaining({
        p_admin_id: adminProfile.id,
        p_trade_id: tradeId,
        p_reason: "Typo correction",
        p_entry_price: 2635,
      })
    );

    const targetId = "55555555-5555-4555-8555-555555555555";
    mockAdminRpc.mockResolvedValueOnce({ error: null });
    mockAdminUpdateUserById.mockResolvedValueOnce({ error: null });

    const banRes = await adminBanPost(
      new Request(`http://localhost/api/admin/traders/${targetId}/ban`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "ban", reason: "Abusive chat messages" }),
      }),
      { params: Promise.resolve({ id: targetId }) }
    );
    expect(banRes.status).toBe(200);
    expect(mockAdminUpdateUserById).toHaveBeenCalledWith(targetId, {
      ban_duration: "876000h",
    });
  });

  it("verifies Phase 6 SQL never provides an override to un-breach accounts", () => {
    const sql = readFileSync(
      path.join(
        process.cwd(),
        "supabase/migrations/202612300004_phase6_admin_friends_chat_cleanup.sql"
      ),
      "utf8"
    );
    expect(sql).toContain("edited_by_admin = true");
    expect(sql).toContain("INSERT INTO public.admin_audit_logs");
    expect(sql.toLowerCase()).not.toContain("is_breached = false");
    expect(sql.toLowerCase()).not.toContain("unbreach");
  });
});
