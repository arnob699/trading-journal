import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "fs";
import path from "path";

const mockRequireApiSession = vi.fn();
const mockSupabaseFrom = vi.fn();
const mockSupabaseRpc = vi.fn();
const mockAdminRpc = vi.fn();
const mockAdminStorageSignedUrls = vi.fn();

vi.mock("@/lib/auth/session", () => ({
  requireApiSession: () => mockRequireApiSession(),
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    rpc: mockAdminRpc,
    storage: {
      from: () => ({
        createSignedUrls: mockAdminStorageSignedUrls,
      }),
    },
  }),
}));

import {
  BADGE_CATALOG,
  STREAK_MILESTONES,
  computeEffectiveLoginStreak,
  getFeaturedAuthorBadges,
  getFrameBorderClass,
} from "@/lib/streaks/badges";
import { POST as streaksPost } from "@/app/api/streaks/route";
import { POST as publicChatPost, GET as publicChatGet } from "@/app/api/chat/public/route";
import { POST as adminModerationPost } from "@/app/api/admin/moderation/route";

describe("Phase 7 Streaks & Badges rules (Section 18)", () => {
  it("defines milestones strictly at 3, 7, 30, 100, 365 and never rewards trades/lots/profit", () => {
    expect(STREAK_MILESTONES).toEqual([3, 7, 30, 100, 365]);

    const disciplineBadges = BADGE_CATALOG.filter(
      (b) => b.category === "feedback_streak"
    );
    const loginBadges = BADGE_CATALOG.filter(
      (b) => b.category === "login_streak"
    );

    expect(disciplineBadges).toHaveLength(5);
    expect(loginBadges).toHaveLength(5);
    expect(disciplineBadges.every((b) => b.prominent === true)).toBe(true);
    expect(loginBadges.every((b) => b.prominent === false)).toBe(true);
    expect(
      BADGE_CATALOG.every(
        (b) => b.category === "feedback_streak" || b.category === "login_streak"
      )
    ).toBe(true);
  });

  it("resets current login streak after missing a Dhaka day while keeping longest streak", () => {
    const keptYesterday = computeEffectiveLoginStreak({
      storedCurrentStreak: 6,
      storedLongestStreak: 12,
      lastClaimedDate: "2026-12-29",
      todayDhaka: "2026-12-30",
    });
    expect(keptYesterday.effectiveCurrentStreak).toBe(6);
    expect(keptYesterday.longestStreak).toBe(12);
    expect(keptYesterday.claimedToday).toBe(false);

    const missedGap = computeEffectiveLoginStreak({
      storedCurrentStreak: 6,
      storedLongestStreak: 12,
      lastClaimedDate: "2026-12-28",
      todayDhaka: "2026-12-30",
    });
    expect(missedGap.effectiveCurrentStreak).toBe(0);
    expect(missedGap.longestStreak).toBe(12);
    expect(missedGap.claimedToday).toBe(false);
  });

  it("prioritizes prominent discipline badge & returns frame trim styles", () => {
    const top = getFeaturedAuthorBadges([
      { badge_category: "login_streak", threshold_days: 30, badge_code: "login_30d" },
      { badge_category: "feedback_streak", threshold_days: 7, badge_code: "discipline_7d" },
      { badge_category: "feedback_streak", threshold_days: 30, badge_code: "discipline_30d" },
    ]);
    expect(top.topDiscipline?.badgeCode).toBe("discipline_30d");
    expect(top.topLogin?.badgeCode).toBe("login_30d");
    expect(getFrameBorderClass("frame_disc_30")).toContain("accent");
  });
});

describe("Phase 7 Streaks API & Public Chat enforcement (Sections 18 & 19)", () => {
  const baseUser = {
    user: { id: "11111111-1111-4111-8111-111111111111", email: "t1@example.com" },
    profile: {
      id: "11111111-1111-4111-8111-111111111111",
      username: "trader_one",
      role: "trader",
      is_banned: false,
      public_chat_muted_until: null,
      public_chat_mute_reason: null,
      active_frame_code: null,
    },
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireApiSession.mockResolvedValue({
      ok: true,
      ctx: baseUser,
      supabase: {
        from: mockSupabaseFrom,
        rpc: mockSupabaseRpc,
      },
    });
  });

  it("prevents claiming the daily login streak twice in the same Asia/Dhaka day", async () => {
    // First claim succeeds using server-side RPC (zero client date parameters)
    mockSupabaseRpc.mockResolvedValueOnce({
      data: {
        today_dhaka: "2026-12-30",
        current_streak: 4,
        longest_streak: 10,
        last_claimed_date: "2026-12-30",
      },
      error: null,
    });
    mockSupabaseFrom.mockReturnValueOnce({
      select: () => ({
        eq: () => ({
          order: async () => ({ data: [], error: null }),
        }),
      }),
    });

    const firstRes = await streaksPost(
      new Request("http://localhost/api/streaks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "claim", backdate: "2026-01-01" }),
      })
    );
    expect(firstRes.status).toBe(201);
    expect(mockSupabaseRpc).toHaveBeenCalledWith("claim_login_streak");

    // Second claim same day returns 409 conflict
    mockSupabaseRpc.mockResolvedValueOnce({
      data: null,
      error: { message: "Login streak already claimed for today (2026-12-30 Asia/Dhaka)" },
    });

    const secondRes = await streaksPost(
      new Request("http://localhost/api/streaks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "claim" }),
      })
    );
    expect(secondRes.status).toBe(409);
  });

  it("blocks banned users and muted users from posting in public chat", async () => {
    mockRequireApiSession.mockResolvedValueOnce({
      ok: false,
      status: 403,
      error: "This account is banned.",
    });

    const bannedRes = await publicChatPost(
      new Request("http://localhost/api/chat/public", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body: "Hello room" }),
      })
    );
    expect(bannedRes.status).toBe(403);

    // Muted user attempt
    const futureMute = new Date(Date.now() + 3600 * 1000).toISOString();
    mockRequireApiSession.mockResolvedValueOnce({
      ok: true,
      ctx: {
        ...baseUser,
        profile: {
          ...baseUser.profile,
          public_chat_muted_until: futureMute,
          public_chat_mute_reason: "Spam",
        },
      },
      supabase: { from: mockSupabaseFrom, rpc: mockSupabaseRpc },
    });

    const mutedRes = await publicChatPost(
      new Request("http://localhost/api/chat/public", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body: "Muted message" }),
      })
    );
    expect(mutedRes.status).toBe(403);
    const mutedJson = await mutedRes.json();
    expect(mutedJson.error.toLowerCase()).toContain("muted");
  });

  it("enforces burst rate limiting (429) and 7-day auto-expiry on public messages", async () => {
    mockSupabaseFrom.mockReturnValueOnce({
      select: () => ({
        eq: () => ({
          gt: async () => ({ count: 5, error: null }),
        }),
      }),
    });

    const rateRes = await publicChatPost(
      new Request("http://localhost/api/chat/public", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body: "6th message in 15s" }),
      })
    );
    expect(rateRes.status).toBe(429);

    // Successful send inserts 7-day expires_at
    const insertSpy = vi.fn(() => ({
      select: () => ({
        single: async () => ({ data: { id: "pm-new" }, error: null }),
      }),
    }));

    mockSupabaseFrom
      .mockReturnValueOnce({
        select: () => ({
          eq: () => ({
            gt: async () => ({ count: 1, error: null }),
          }),
        }),
      })
      .mockReturnValueOnce({
        insert: insertSpy,
      });

    const okRes = await publicChatPost(
      new Request("http://localhost/api/chat/public", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body: "Focused London open" }),
      })
    );
    expect(okRes.status).toBe(201);
    const payload = (insertSpy.mock.calls[0] as unknown as [Record<string, unknown>])[0];
    const diffDays =
      (new Date(String(payload.expires_at)).getTime() - Date.now()) /
      (1000 * 60 * 60 * 24);
    expect(diffDays).toBeGreaterThan(6.9);
    expect(diffDays).toBeLessThanOrEqual(7.05);
  });

  it("only allows admin to pin announcements or mute/unmute traders in public chat", async () => {
    const traderPinRes = await adminModerationPost(
      new Request("http://localhost/api/admin/moderation", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "pin",
          message_id: "22222222-2222-4222-8222-222222222222",
          reason: "Try pin",
        }),
      })
    );
    expect(traderPinRes.status).toBe(403);

    // Admin pin succeeds and invokes audit-logged RPC
    mockRequireApiSession.mockResolvedValueOnce({
      ok: true,
      ctx: {
        ...baseUser,
        profile: { ...baseUser.profile, role: "admin" },
      },
      supabase: { from: mockSupabaseFrom, rpc: mockSupabaseRpc },
    });
    mockAdminRpc.mockResolvedValueOnce({ data: { id: "m1", is_pinned: true }, error: null });

    const adminPinRes = await adminModerationPost(
      new Request("http://localhost/api/admin/moderation", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "pin",
          message_id: "22222222-2222-4222-8222-222222222222",
          reason: "Weekly rules reminder",
        }),
      })
    );
    expect(adminPinRes.status).toBe(200);
    expect(mockAdminRpc).toHaveBeenCalledWith(
      "admin_pin_public_message",
      expect.objectContaining({
        p_admin_id: baseUser.user.id,
        p_pinned: true,
      })
    );
  });

  it("signs non-expired public message images via chat-images and returns blocked filter list", async () => {
    mockSupabaseRpc.mockResolvedValueOnce({
      data: [
        {
          id: "pm1",
          user_id: "u2",
          reply_to_id: null,
          body: "Chart view",
          image_storage_path: "u2/pic.png",
          is_pinned: false,
          pinned_at: null,
          created_at: new Date().toISOString(),
          expires_at: new Date(Date.now() + 86400 * 1000).toISOString(),
          author: {
            id: "u2",
            username: "peer",
            display_name: "Peer",
            role: "trader",
            active_frame_code: "frame_disc_7",
            appear_offline: false,
            last_seen_at: null,
            badges: [],
          },
          reply_preview: null,
        },
      ],
      error: null,
    });
    mockSupabaseFrom.mockReturnValueOnce({
      select: () => ({
        eq: async () => ({ data: [{ blocked_id: "u3" }], error: null }),
      }),
    });
    mockAdminStorageSignedUrls.mockResolvedValueOnce({
      data: [{ path: "u2/pic.png", signedUrl: "https://signed.example/u2/pic.png" }],
    });

    const res = await publicChatGet();
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.messages[0].image_url).toBe("https://signed.example/u2/pic.png");
    expect(json.blockedIds).toEqual(["u3"]);
  });

  it("verifies Phase 6 & 7 SQL enforces server-time claims, rate limit, block hiding & deletes expired pinned posts", () => {
    const sql6 = readFileSync(
      path.join(
        process.cwd(),
        "supabase/migrations/202612300004_phase6_admin_friends_chat_cleanup.sql"
      ),
      "utf8"
    );
    const sql7 = readFileSync(
      path.join(
        process.cwd(),
        "supabase/migrations/202612300005_phase7_streaks_and_public_chat.sql"
      ),
      "utf8"
    );

    // Pinned messages must ALSO be deleted after 7 days (never exempted in cleanup)
    expect(sql6).toContain("DELETE FROM public.public_messages WHERE expires_at <= p_now");
    expect(sql6).not.toContain("is_pinned = false");

    // Streak claims strictly use server dhaka_date(now())
    expect(sql7).toContain("v_today date := public.dhaka_date(now())");
    expect(sql7).toContain("claim_login_streak()");
    expect(sql7).toContain("Rate limit exceeded");
    expect(sql7).toContain("ub.blocker_id = auth.uid()");
  });
});
