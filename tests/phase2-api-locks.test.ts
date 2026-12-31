import { beforeEach, describe, expect, it, vi } from "vitest";

const mockRequireApiSession = vi.fn();
const mockFetchSingleTrade = vi.fn();
const mockSupabaseFrom = vi.fn();

vi.mock("@/lib/auth/session", () => ({
  requireApiSession: () => mockRequireApiSession(),
}));

vi.mock("@/lib/trades/server-queries", () => ({
  fetchSingleTrade: (...args: unknown[]) => mockFetchSingleTrade(...args),
  fetchUserTrades: vi.fn().mockResolvedValue([]),
}));

import { POST as createTradePost } from "@/app/api/trades/route";
import {
  PATCH as patchTrade,
  DELETE as deleteTrade,
} from "@/app/api/trades/[id]/route";
import {
  PATCH as patchPartialClose,
  DELETE as deletePartialClose,
} from "@/app/api/trades/[id]/partial-closes/[pcId]/route";

describe("Phase 2 server edit lock & breach enforcement", () => {
  const pastIso = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString();
  const futureIso = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();
  const recentOpenIso = new Date(Date.now() - 5 * 60 * 1000).toISOString();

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

  it("rejects backdated trade inserts past the entry lock deadline", async () => {
    const req = new Request("http://localhost/api/trades", {
      method: "POST",
      body: JSON.stringify({
        asset: "XAUUSD",
        direction: "buy",
        opened_at: pastIso,
        entry_price: 2640,
        accounts: [
          {
            account_id: "11111111-1111-4111-8111-111111111111",
            lot_size: 1,
            initial_risk_amount: 500,
          },
        ],
      }),
    });

    const res = await createTradePost(req);
    expect(res.status).toBe(423);
  });

  it("rejects future opening times", async () => {
    const req = new Request("http://localhost/api/trades", {
      method: "POST",
      body: JSON.stringify({
        asset: "XAUUSD",
        direction: "buy",
        opened_at: futureIso,
        entry_price: 2640,
        accounts: [
          {
            account_id: "11111111-1111-4111-8111-111111111111",
            lot_size: 1,
            initial_risk_amount: 500,
          },
        ],
      }),
    });

    const res = await createTradePost(req);
    expect(res.status).toBe(400);
  });

  it("rejects trades opened after an account's breach timestamp", async () => {
    const breachedAt = new Date(Date.now() - 20 * 60 * 1000).toISOString();
    mockSupabaseFrom.mockReturnValue({
      select: () => ({
        eq: () => ({
          in: async () => ({
            data: [
              {
                id: "11111111-1111-4111-8111-111111111111",
                nickname: "Breached Prop",
                is_breached: true,
                breached_at: breachedAt,
                size: 100000,
                usd_conversion_rate: 1,
                max_risk_per_trade: 1,
              },
            ],
            error: null,
          }),
        }),
      }),
    });

    const req = new Request("http://localhost/api/trades", {
      method: "POST",
      body: JSON.stringify({
        asset: "XAUUSD",
        direction: "buy",
        opened_at: recentOpenIso,
        entry_price: 2640,
        accounts: [
          {
            account_id: "11111111-1111-4111-8111-111111111111",
            lot_size: 1,
            initial_risk_amount: 500,
          },
        ],
      }),
    });

    const res = await createTradePost(req);
    expect(res.status).toBe(409);
    const json = await res.json();
    expect(json.error).toContain("breached");
  });

  it("blocks editing or deleting locked trade entry data even via direct API call", async () => {
    mockFetchSingleTrade.mockResolvedValue({
      id: "trade-1",
      opened_at: pastIso,
      entry_lock_at: pastIso,
      closed_at: null,
      close_lock_at: null,
      trade_accounts: [
        {
          id: "ta-1",
          account_id: "11111111-1111-4111-8111-111111111111",
          lot_size: 1,
          initial_risk_amount: 500,
        },
      ],
      partial_closes: [],
      charts: [],
    });

    const patchReq = new Request("http://localhost/api/trades/trade-1", {
      method: "PATCH",
      body: JSON.stringify({
        action: "update_entry",
        asset: "EURUSD",
        direction: "sell",
        opened_at: recentOpenIso,
        entry_price: 1.05,
        accounts: [
          {
            account_id: "11111111-1111-4111-8111-111111111111",
            lot_size: 2,
            initial_risk_amount: 1000,
          },
        ],
      }),
    });
    const patchRes = await patchTrade(patchReq, {
      params: Promise.resolve({ id: "trade-1" }),
    });
    expect(patchRes.status).toBe(423);

    const delReq = new Request("http://localhost/api/trades/trade-1", {
      method: "DELETE",
    });
    const delRes = await deleteTrade(delReq, {
      params: Promise.resolve({ id: "trade-1" }),
    });
    expect(delRes.status).toBe(423);
  });

  it("blocks editing locked close data even via direct API call", async () => {
    mockFetchSingleTrade.mockResolvedValue({
      id: "trade-1",
      opened_at: pastIso,
      entry_lock_at: pastIso,
      closed_at: pastIso,
      close_lock_at: pastIso,
      trade_accounts: [{ id: "ta-1" }],
      partial_closes: [],
      charts: [],
    });

    const req = new Request("http://localhost/api/trades/trade-1", {
      method: "PATCH",
      body: JSON.stringify({
        action: "close_full",
        closed_at: recentOpenIso,
        exit_price: 2660,
        account_pnls: [{ trade_account_id: "ta-1", net_pnl_amount: 1200 }],
      }),
    });
    const res = await patchTrade(req, {
      params: Promise.resolve({ id: "trade-1" }),
    });
    expect(res.status).toBe(423);
  });

  it("enforces partial close locks individually on PATCH and DELETE", async () => {
    mockFetchSingleTrade.mockResolvedValue({
      id: "trade-1",
      opened_at: pastIso,
      entry_lock_at: pastIso,
      trade_accounts: [{ id: "ta-1" }],
      partial_closes: [
        {
          id: "pc-locked",
          trade_account_id: "ta-1",
          close_lock_at: pastIso,
        },
      ],
      charts: [],
    });

    const patchReq = new Request(
      "http://localhost/api/trades/trade-1/partial-closes/pc-locked",
      {
        method: "PATCH",
        body: JSON.stringify({
          closed_at: recentOpenIso,
          exit_price: 2655,
          lot_size: 0.5,
          net_pnl_amount: 500,
        }),
      }
    );
    const patchRes = await patchPartialClose(patchReq, {
      params: Promise.resolve({ id: "trade-1", pcId: "pc-locked" }),
    });
    expect(patchRes.status).toBe(423);

    const delReq = new Request(
      "http://localhost/api/trades/trade-1/partial-closes/pc-locked",
      { method: "DELETE" }
    );
    const delRes = await deletePartialClose(delReq, {
      params: Promise.resolve({ id: "trade-1", pcId: "pc-locked" }),
    });
    expect(delRes.status).toBe(423);
  });

  it("saves a closed trade via immediate_close in POST /api/trades", async () => {
    const accId = "11111111-1111-4111-8111-111111111111";
    const tradeId = "22222222-2222-4222-8222-222222222222";
    const tradeUpdateSpy = vi.fn(() => ({
      eq: async () => ({ error: null }),
    }));
    const taInsertSpy = vi.fn(async () => ({ error: null }));

    mockSupabaseFrom.mockImplementation((table: string) => {
      if (table === "accounts") {
        return {
          select: () => ({
            eq: () => ({
              in: async () => ({
                data: [
                  {
                    id: accId,
                    nickname: "Main Acc",
                    size: 10000,
                    usd_conversion_rate: 1,
                    max_risk_per_trade: 2,
                    is_breached: false,
                    breached_at: null,
                  },
                ],
                error: null,
              }),
            }),
          }),
        };
      }
      if (table === "trades") {
        return {
          insert: () => ({
            select: () => ({
              single: async () => ({
                data: { id: tradeId, status: "open" },
                error: null,
              }),
            }),
          }),
          update: tradeUpdateSpy,
        };
      }
      if (table === "trade_accounts") {
        return { insert: taInsertSpy };
      }
      if (table === "profiles") {
        return { update: () => ({ eq: async () => ({ error: null }) }) };
      }
      if (table === "trade_drafts") {
        return {
          delete: () => ({
            eq: () => ({
              is: async () => ({ error: null }),
            }),
          }),
        };
      }
      return {};
    });

    mockFetchSingleTrade.mockResolvedValue({
      id: tradeId,
      status: "closed",
      net_r: 2.0,
      result: "win",
    });

    const closeIso = new Date(Date.now() - 1000).toISOString();
    const req = new Request("http://localhost/api/trades", {
      method: "POST",
      body: JSON.stringify({
        asset: "XAUUSD",
        direction: "buy",
        opened_at: recentOpenIso,
        entry_price: 2640,
        accounts: [{ account_id: accId, lot_size: 0.5, initial_risk_amount: 100 }],
        immediate_close: {
          closed_at: closeIso,
          exit_price: 2660,
          mistake_tags: [],
          exit_notes: "Target hit",
          account_pnls: [{ account_id: accId, net_pnl_amount: 200 }],
        },
      }),
    });

    const res = await createTradePost(req);
    const json = await res.json();
    expect(res.status).toBe(201);
    expect(json.trade.id).toBe(tradeId);
    expect(json.trade.status).toBe("closed");
    expect(taInsertSpy).toHaveBeenCalledWith([
      expect.objectContaining({
        trade_id: tradeId,
        account_id: accId,
        net_pnl_amount: 200,
        status: "closed",
      }),
    ]);
    expect(tradeUpdateSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        exit_price: 2660,
        status: "closed",
      })
    );
  });
});
