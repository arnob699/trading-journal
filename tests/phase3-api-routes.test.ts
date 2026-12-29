import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockRequireApiSession = vi.fn();
const mockAdminRpc = vi.fn();
const mockSupabaseFrom = vi.fn();

vi.mock("@/lib/auth/session", () => ({
  requireApiSession: () => mockRequireApiSession(),
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    rpc: mockAdminRpc,
  }),
}));

import { POST as feedbackPost } from "@/app/api/feedback/route";
import { POST as cronRemindersPost } from "@/app/api/cron/feedback-reminders/route";
import { POST as cronFlagsPost } from "@/app/api/cron/discipline-flags/route";
import { dhakaDateTimeToUtc } from "@/lib/time/dhaka";

describe("Phase 3 feedback & cron routes", () => {
  const origCronSecret = process.env.CRON_SECRET;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    process.env.CRON_SECRET = "test-cron-secret";
    mockRequireApiSession.mockResolvedValue({
      ok: true,
      ctx: {
        user: { id: "user-1", email: "trader@example.com" },
        profile: { id: "user-1", role: "trader", is_banned: false },
      },
      supabase: {
        from: mockSupabaseFrom,
      },
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    process.env.CRON_SECRET = origCronSecret;
  });

  it("rejects feedback submission outside the 23:00-02:00 BST window", async () => {
    vi.setSystemTime(dhakaDateTimeToUtc("2026-12-28", "15:00:00"));
    const req = new Request("http://localhost/api/feedback", {
      method: "POST",
      body: JSON.stringify({
        feedback_date: "2026-12-28",
        submission_type: "no_trade",
      }),
    });
    const res = await feedbackPost(req);
    expect(res.status).toBe(423);
  });

  it("rejects No Trade Today when trades were opened on that date", async () => {
    vi.setSystemTime(dhakaDateTimeToUtc("2026-12-28", "23:15:00"));
    mockSupabaseFrom.mockReturnValue({
      select: () => ({
        eq: () => ({
          eq: async () => ({ count: 1 }),
        }),
      }),
    });

    const req = new Request("http://localhost/api/feedback", {
      method: "POST",
      body: JSON.stringify({
        feedback_date: "2026-12-28",
        submission_type: "no_trade",
      }),
    });
    const res = await feedbackPost(req);
    expect(res.status).toBe(409);
  });

  it("allows valid No Trade Today within 23:00-02:00 BST when 0 trades opened", async () => {
    vi.setSystemTime(dhakaDateTimeToUtc("2026-12-29", "01:15:00"));
    mockSupabaseFrom.mockImplementation((table: string) => {
      if (table === "trades") {
        return {
          select: () => ({
            eq: () => ({
              eq: async () => ({ count: 0 }),
            }),
          }),
        };
      }
      if (table === "daily_feedback") {
        return {
          upsert: () => ({
            select: () => ({
              single: async () => ({
                data: {
                  id: "fb-1",
                  feedback_date: "2026-12-28",
                  submission_type: "no_trade",
                },
                error: null,
              }),
            }),
          }),
        };
      }
      return {
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({
              data: { current_feedback_streak: 1, longest_feedback_streak: 1 },
            }),
          }),
        }),
      };
    });

    const req = new Request("http://localhost/api/feedback", {
      method: "POST",
      body: JSON.stringify({
        feedback_date: "2026-12-28",
        submission_type: "no_trade",
        no_trade_note: "No valid setups",
      }),
    });
    const res = await feedbackPost(req);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.feedback.submission_type).toBe("no_trade");
  });

  it("protects cron endpoints with CRON_SECRET and invokes scheduled RPCs", async () => {
    const unauthReq = new Request("http://localhost/api/cron/discipline-flags", {
      method: "POST",
    });
    const unauthRes = await cronFlagsPost(unauthReq);
    expect(unauthRes.status).toBe(401);

    mockAdminRpc.mockResolvedValue({ data: 2, error: null });
    const authReq = new Request(
      "http://localhost/api/cron/feedback-reminders?stage=23_00",
      {
        method: "POST",
        headers: { Authorization: "Bearer test-cron-secret" },
      }
    );
    const authRes = await cronRemindersPost(authReq);
    expect(authRes.status).toBe(200);
    expect(mockAdminRpc).toHaveBeenCalledWith(
      "run_daily_feedback_reminders",
      expect.objectContaining({ p_stage: "23_00" })
    );
  });
});
