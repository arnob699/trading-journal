import { beforeEach, describe, expect, it, vi } from "vitest";

const mockRequireApiSession = vi.fn();
const mockAdminRpc = vi.fn();
const mockSignInWithPassword = vi.fn();
const mockSupabaseFrom = vi.fn();

vi.mock("@/lib/auth/session", () => ({
  requireApiSession: () => mockRequireApiSession(),
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    rpc: mockAdminRpc,
  }),
}));

vi.mock("@/lib/supabase/env", () => ({
  getSupabasePublicEnv: () => ({
    url: "https://example.supabase.co",
    anonKey: "anon-key",
  }),
  isSupabaseConfigured: () => true,
}));

vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({
    auth: {
      signInWithPassword: mockSignInWithPassword,
    },
  }),
}));

import { POST as breachAccountPost } from "@/app/api/accounts/[id]/breach/route";
import { DELETE as deleteAccount } from "@/app/api/accounts/[id]/route";

describe("Breach & account route enforcement", () => {
  beforeEach(() => {
    vi.clearAllMocks();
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

  it("rejects breach when password re-verification fails", async () => {
    mockSupabaseFrom.mockReturnValue({
      select: () => ({
        eq: () => ({
          eq: () => ({
            maybeSingle: async () => ({
              data: { id: "acc-1", is_breached: false },
              error: null,
            }),
          }),
        }),
      }),
    });
    mockSignInWithPassword.mockResolvedValue({
      data: { user: null },
      error: { message: "Invalid login credentials" },
    });

    const req = new Request("http://localhost/api/accounts/acc-1/breach", {
      method: "POST",
      body: JSON.stringify({ password: "wrong-password" }),
    });
    const res = await breachAccountPost(req, {
      params: Promise.resolve({ id: "acc-1" }),
    });
    const json = await res.json();

    expect(res.status).toBe(401);
    expect(json.error).toContain("Incorrect password");
    expect(mockAdminRpc).not.toHaveBeenCalled();
  });

  it("rejects re-breaching an already breached account", async () => {
    mockSupabaseFrom.mockReturnValue({
      select: () => ({
        eq: () => ({
          eq: () => ({
            maybeSingle: async () => ({
              data: { id: "acc-1", is_breached: true },
              error: null,
            }),
          }),
        }),
      }),
    });

    const req = new Request("http://localhost/api/accounts/acc-1/breach", {
      method: "POST",
      body: JSON.stringify({ password: "correct-password" }),
    });
    const res = await breachAccountPost(req, {
      params: Promise.resolve({ id: "acc-1" }),
    });
    expect(res.status).toBe(409);
    expect(mockSignInWithPassword).not.toHaveBeenCalled();
  });

  it("marks account permanently breached once password is verified", async () => {
    mockSupabaseFrom.mockReturnValue({
      select: () => ({
        eq: () => ({
          eq: () => ({
            maybeSingle: async () => ({
              data: { id: "acc-1", is_breached: false },
              error: null,
            }),
          }),
        }),
      }),
    });
    mockSignInWithPassword.mockResolvedValue({
      data: { user: { id: "user-1" } },
      error: null,
    });
    mockAdminRpc.mockResolvedValue({
      data: {
        id: "acc-1",
        is_breached: true,
        breached_at: "2026-12-28T00:00:00Z",
      },
      error: null,
    });

    const req = new Request("http://localhost/api/accounts/acc-1/breach", {
      method: "POST",
      body: JSON.stringify({ password: "correct-password" }),
    });
    const res = await breachAccountPost(req, {
      params: Promise.resolve({ id: "acc-1" }),
    });
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.account.is_breached).toBe(true);
    expect(mockAdminRpc).toHaveBeenCalledWith("mark_account_breached_verified", {
      p_account_id: "acc-1",
      p_user_id: "user-1",
    });
  });

  it("returns 409 when deleting an account that has trades", async () => {
    mockSupabaseFrom.mockReturnValue({
      delete: () => ({
        eq: () => ({
          eq: async () => ({
            error: {
              code: "P0001",
              message: "Accounts with trades cannot be deleted",
            },
          }),
        }),
      }),
    });

    const req = new Request("http://localhost/api/accounts/acc-1", {
      method: "DELETE",
    });
    const res = await deleteAccount(req, {
      params: Promise.resolve({ id: "acc-1" }),
    });
    expect(res.status).toBe(409);
  });
});
