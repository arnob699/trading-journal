import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "fs";
import path from "path";

const mockRequireApiSession = vi.fn();
const mockSupabaseFrom = vi.fn();
const mockSupabaseRpc = vi.fn();
const mockCreateSignedUrl = vi.fn();

vi.mock("@/lib/auth/session", () => ({
  requireApiSession: () => mockRequireApiSession(),
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    storage: {
      from: () => ({
        createSignedUrl: mockCreateSignedUrl,
      }),
    },
  }),
}));

import { sanitizePublicTraderOverview } from "@/lib/privacy/public-trader";
import {
  getDefaultPeriodKey,
  isValidPeriodKey,
  rankClosedTradesForLeaderboard,
} from "@/lib/leaderboard/periods";
import { POST as shareChartPost } from "@/app/api/trades/[id]/charts/[chartId]/share/route";
import { GET as publicTraderGet } from "@/app/api/traders/[username]/route";

describe("Privacy masking & zero leak guarantees (Section 10)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireApiSession.mockResolvedValue({
      ok: true,
      ctx: {
        user: { id: "viewer-user", email: "viewer@example.com" },
        profile: { id: "viewer-user", role: "trader", is_banned: false },
      },
      supabase: {
        from: mockSupabaseFrom,
        rpc: mockSupabaseRpc,
      },
    });
  });

  it("strips all hidden fields, private storage paths, and unshared data from public trader overview", async () => {
    const rawWithAccidentalLeak = {
      profile: {
        id: "owner-1",
        username: "alpha_fx",
        display_name: "Alpha",
        registered_date_dhaka: "2026-12-01",
        ban_reason: "SECRET_BAN_NOTE",
      },
      discipline_flags: [],
      trades: [
        {
          id: "t-1",
          asset: "XAUUSD",
          direction: "buy",
          opened_at: "2026-12-28T10:00:00Z",
          opened_date_dhaka: "2026-12-28",
          entry_price: 2640,
          stop_loss: 2630,
          take_profit: 2670,
          has_defined_edge: true,
          is_rule_violation: false,
          risk_followed: true,
          status: "closed",
          closed_at: "2026-12-28T12:00:00Z",
          closed_date_dhaka: "2026-12-28",
          exit_price: 2660,
          net_r: 2.0,
          result: "win",
          // Secret values that must NEVER survive sanitization:
          lot_size: 4.5,
          initial_risk_amount: 1250,
          net_pnl_usd: 2500,
          strategy_name: "SECRET_STRATEGY_XYZ",
          firm_or_broker_name: "SECRET_BROKER",
          emotion_tag: "SECRET_EMOTION",
          mistake_tags: ["SECRET_MISTAKE"],
          exit_notes: "SECRET_EXIT_NOTE",
        },
      ],
      shared_charts: [
        {
          id: "c-1",
          trade_id: "t-1",
          phase: "open",
          source_type: "storage_image",
          storage_path: "owner-1/t-1/secret-path.png",
          reason: "Clean break",
          created_at: "2026-12-28T10:01:00Z",
        },
      ],
    };

    const sanitized = await sanitizePublicTraderOverview(
      rawWithAccidentalLeak,
      async (p) => `https://signed.example/${encodeURIComponent(p)}?token=120s`
    );

    const serialized = JSON.stringify(sanitized);
    expect(serialized).not.toContain("SECRET_");
    expect(serialized).not.toContain("lot_size");
    expect(serialized).not.toContain("initial_risk_amount");
    expect(serialized).not.toContain("net_pnl_usd");
    expect(serialized).not.toContain("storage_path");
    expect(sanitized.shared_charts[0].signed_url).toContain("token=120s");
  });

  it("serves public trader via API with signed shared URLs and zero private data", async () => {
    mockSupabaseRpc.mockResolvedValue({
      data: {
        profile: {
          id: "owner-1",
          username: "alpha_fx",
          display_name: "Alpha",
          registered_date_dhaka: "2026-12-01",
        },
        discipline_flags: [],
        trades: [],
        shared_charts: [
          {
            id: "c-1",
            trade_id: "t-1",
            phase: "open",
            source_type: "storage_image",
            storage_path: "owner-1/t-1/chart.png",
            reason: "Breakout",
            created_at: "2026-12-28T10:00:00Z",
          },
        ],
      },
      error: null,
    });
    mockCreateSignedUrl.mockResolvedValue({
      data: { signedUrl: "https://supabase.co/signed/120s" },
    });

    const res = await publicTraderGet(
      new Request("http://localhost/api/traders/alpha_fx"),
      { params: Promise.resolve({ username: "alpha_fx" }) }
    );
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.overview.shared_charts[0].signed_url).toBe(
      "https://supabase.co/signed/120s"
    );
    expect(json.overview.shared_charts[0].storage_path).toBeUndefined();
  });

  it("requires privacy confirmation checkbox before sharing a screenshot", async () => {
    const res = await shareChartPost(
      new Request("http://localhost/api/trades/t1/charts/c1/share", {
        method: "POST",
        body: JSON.stringify({ share: true, confirm_no_private_info: false }),
      }),
      { params: Promise.resolve({ id: "t1", chartId: "c1" }) }
    );
    expect(res.status).toBe(400);
  });
});

describe("Leaderboard minimums, rank ordering & copied trade deduplication", () => {
  it("counts a trade copied across several accounts ONCE on the leaderboard and enforces min thresholds", () => {
    const trades = [
      // Trader A has 1 trade copied across 3 accounts (same trade id 't-copied') + 2 more = 3 unique trades (meets weekly 3!)
      { id: "t-copied", user_id: "uA", username: "alpha", net_r: 2.0, result: "win" as const },
      { id: "t-copied", user_id: "uA", username: "alpha", net_r: 2.0, result: "win" as const },
      { id: "t-copied", user_id: "uA", username: "alpha", net_r: 2.0, result: "win" as const },
      { id: "t-2", user_id: "uA", username: "alpha", net_r: 1.0, result: "win" as const },
      { id: "t-3", user_id: "uA", username: "alpha", net_r: -0.5, result: "loss" as const },
      // Trader B has only 2 trades (unranked for weekly min 3 even with higher R)
      { id: "t-b1", user_id: "uB", username: "bravo", net_r: 5.0, result: "win" as const },
      { id: "t-b2", user_id: "uB", username: "bravo", net_r: 5.0, result: "win" as const },
    ];

    const flags = new Map([["uA", 1]]);
    const weekly = rankClosedTradesForLeaderboard("weekly", trades, flags);

    const alpha = weekly.find((r) => r.username === "alpha")!;
    const bravo = weekly.find((r) => r.username === "bravo")!;

    expect(alpha.trade_count).toBe(3); // Copied trade counted once
    expect(alpha.net_r).toBe(2.5);
    expect(alpha.is_ranked).toBe(true);
    expect(alpha.live_rank).toBe(1);
    expect(alpha.discipline_flags_count).toBe(1);

    expect(bravo.is_ranked).toBe(false);
    expect(bravo.live_rank).toBeNull();

    // Monthly threshold is 10 -> alpha is unranked
    const monthly = rankClosedTradesForLeaderboard("monthly", trades, flags);
    expect(monthly.every((r) => !r.is_ranked)).toBe(true);
  });

  it("formats and validates weekly, monthly, yearly, and overall keys", () => {
    expect(isValidPeriodKey("weekly", getDefaultPeriodKey("weekly"))).toBe(true);
    expect(isValidPeriodKey("monthly", "2026-12")).toBe(true);
    expect(isValidPeriodKey("yearly", "2026")).toBe(true);
    expect(isValidPeriodKey("overall", "all")).toBe(true);
    expect(isValidPeriodKey("monthly", "2026-13")).toBe(false);
  });
});

describe("Phase 5 SQL privacy & leaderboard migration invariants", () => {
  const sql = readFileSync(
    path.join(
      process.cwd(),
      "supabase/migrations/202612300003_phase5_privacy_and_leaderboard.sql"
    ),
    "utf8"
  );

  it("restricts shared charts to confirmed shared rows and excludes banned users", () => {
    expect(sql).toContain("tc.is_shared = true");
    expect(sql).toContain("tc.privacy_confirmed_at IS NOT NULL");
    expect(sql).toContain("p.is_banned = false");
    expect(sql).not.toContain("t.strategy_version_id");
    expect(sql).not.toContain("t.emotion_tag");
    expect(sql).not.toContain("t.mistake_tags");
  });
});
