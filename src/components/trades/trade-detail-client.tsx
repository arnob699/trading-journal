"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  Edit3,
  Lock,
  Plus,
  Shield,
  Trash2,
} from "lucide-react";
import { formatCurrency, formatSignedCurrency, pnlTextClass } from "@/lib/format";
import { formatDhakaDisplay } from "@/lib/time/dhaka";
import {
  dhakaDateTimeInputToIso,
  formatSignedR,
  isEditableAtTime,
  rTextClass,
  toDhakaDateTimeInput,
} from "@/lib/trades/calculations";
import type {
  AccountWithEstimates,
  StrategyWithVersions,
  TradeDirection,
  TradePartialClose,
  TradeRuleCheck,
  TradeWithDetails,
} from "@/lib/types/database";
import { CountdownBadge } from "@/components/ui/countdown-badge";
import { ChartAttachments, type DraftChartItem } from "./chart-attachments";

const MISTAKE_TAGS = [
  "Early Entry",
  "Late Entry",
  "Oversized",
  "Moved SL",
  "Early Exit",
  "Chased Price",
];

export function TradeDetailClient({
  initialTrade,
  accounts,
  strategies,
  serverNowIso,
}: {
  initialTrade: TradeWithDetails;
  accounts: AccountWithEstimates[];
  strategies: StrategyWithVersions[];
  serverNowIso?: string;
}) {
  const router = useRouter();
  const [mountMs] = useState<number>(() => Date.now());
  const clockOffsetMs = serverNowIso ? Date.parse(serverNowIso) - mountMs : 0;
  const getServerNowDhakaInput = () =>
    toDhakaDateTimeInput(new Date(Date.now() + clockOffsetMs));
  const [trade, setTrade] = useState<TradeWithDetails>(initialTrade);
  const [nowTick, setNowTick] = useState<Date>(() => new Date());
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Entry Edit mode
  const [editingEntry, setEditingEntry] = useState(false);
  const [entryAsset, setEntryAsset] = useState(trade.asset);
  const [entryDir, setEntryDir] = useState<TradeDirection>(trade.direction);
  const [entryOpenedLocal, setEntryOpenedLocal] = useState(
    toDhakaDateTimeInput(trade.opened_at)
  );
  const [entryPrice, setEntryPrice] = useState(String(trade.entry_price));
  const [stopLoss, setStopLoss] = useState(
    trade.stop_loss !== null ? String(trade.stop_loss) : ""
  );
  const [takeProfit, setTakeProfit] = useState(
    trade.take_profit !== null ? String(trade.take_profit) : ""
  );
  const [riskFollowed, setRiskFollowed] = useState(trade.risk_followed);
  const [emotionTag, setEmotionTag] = useState(trade.emotion_tag ?? "");
  const [ruleChecks, setRuleChecks] = useState<TradeRuleCheck[]>(
    trade.rule_checks ?? []
  );
  const [entryAllocations, setEntryAllocations] = useState<
    Record<string, { lot_size: string; initial_risk_amount: string }>
  >(() => {
    const map: Record<string, { lot_size: string; initial_risk_amount: string }> =
      {};
    for (const ta of trade.trade_accounts) {
      map[ta.account_id] = {
        lot_size: String(ta.lot_size),
        initial_risk_amount: String(ta.initial_risk_amount),
      };
    }
    return map;
  });

  // Full Close / Edit Close state
  const [closedAtLocal, setClosedAtLocal] = useState(
    trade.closed_at
      ? toDhakaDateTimeInput(trade.closed_at)
      : toDhakaDateTimeInput(serverNowIso ? new Date(serverNowIso) : new Date())
  );
  const [exitPrice, setExitPrice] = useState(
    trade.exit_price !== null ? String(trade.exit_price) : ""
  );
  const [mistakeTags, setMistakeTags] = useState<string[]>(
    trade.mistake_tags ?? []
  );
  const [exitNotes, setExitNotes] = useState(trade.exit_notes ?? "");
  const [closePnls, setClosePnls] = useState<Record<string, string>>(() => {
    const map: Record<string, string> = {};
    for (const ta of trade.trade_accounts) {
      map[ta.id] =
        ta.net_pnl_amount !== null && trade.partial_closes.length === 0
          ? String(ta.net_pnl_amount)
          : "";
    }
    return map;
  });

  // Partial Close form state
  const [showPartialForm, setShowPartialForm] = useState(false);
  const [pcTradeAccountId, setPcTradeAccountId] = useState(
    trade.trade_accounts.find((ta) => Number(ta.remaining_lot_size) > 0)?.id ??
      trade.trade_accounts[0]?.id ??
      ""
  );
  const [pcClosedAtLocal, setPcClosedAtLocal] = useState(
    toDhakaDateTimeInput()
  );
  const [pcExitPrice, setPcExitPrice] = useState("");
  const [pcLotSize, setPcLotSize] = useState("");
  const [pcNetPnl, setPcNetPnl] = useState("");
  const [editingPc, setEditingPc] = useState<TradePartialClose | null>(null);
  const [shareModalItem, setShareModalItem] = useState<DraftChartItem | null>(
    null
  );
  const [shareConfirmed, setShareConfirmed] = useState(false);

  useEffect(() => {
    const timer = setInterval(() => setNowTick(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  const entryEditable = isEditableAtTime(trade.entry_lock_at, nowTick);
  const closeEditable =
    !trade.closed_at || isEditableAtTime(trade.close_lock_at, nowTick);
  const hasRemainingLots = trade.trade_accounts.some(
    (ta) => Number(ta.remaining_lot_size) > 0
  );

  const reloadTrade = async () => {
    const res = await fetch(`/api/trades/${trade.id}`);
    if (res.ok) {
      const json = await res.json();
      setTrade(json.trade);
    }
    router.refresh();
  };

  const handleSaveEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await fetch(`/api/trades/${trade.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update_entry",
          asset: entryAsset,
          direction: entryDir,
          opened_at: dhakaDateTimeInputToIso(entryOpenedLocal),
          entry_price: Number(entryPrice),
          stop_loss: stopLoss.trim() ? Number(stopLoss) : null,
          take_profit: takeProfit.trim() ? Number(takeProfit) : null,
          strategy_version_id: trade.strategy_version_id,
          rule_checks: ruleChecks,
          has_defined_edge: trade.has_defined_edge,
          risk_followed: riskFollowed,
          emotion_tag: emotionTag.trim() || null,
          accounts: trade.trade_accounts.map((ta) => ({
            account_id: ta.account_id,
            lot_size: Number(entryAllocations[ta.account_id]?.lot_size ?? ta.lot_size),
            initial_risk_amount: Number(
              entryAllocations[ta.account_id]?.initial_risk_amount ??
                ta.initial_risk_amount
            ),
          })),
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || "Failed to update entry");
        setBusy(false);
        return;
      }
      setTrade(json.trade);
      setEditingEntry(false);
      setBusy(false);
      router.refresh();
    } catch {
      setError("Network error while saving entry.");
      setBusy(false);
    }
  };

  const handleFullClose = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!closedAtLocal) {
      setError("Enter a valid closing time.");
      return;
    }
    const parsedClosedIso = dhakaDateTimeInputToIso(closedAtLocal);
    if (Number.isNaN(new Date(parsedClosedIso).getTime())) {
      setError("Enter a valid closing time.");
      return;
    }
    const parsedExit = Number(exitPrice);
    if (!Number.isFinite(parsedExit) || parsedExit <= 0) {
      setError("Enter a valid exit price.");
      return;
    }

    const targetAccounts =
      trade.partial_closes.length > 0
        ? trade.trade_accounts.filter((ta) => Number(ta.remaining_lot_size) > 0)
        : trade.trade_accounts;

    for (const ta of targetAccounts) {
      const raw = closePnls[ta.id];
      const val = Number(raw);
      if (raw === undefined || String(raw).trim() === "" || !Number.isFinite(val)) {
        setError(`Enter net P&L for ${ta.account?.nickname ?? "every account"}.`);
        return;
      }
    }

    setBusy(true);
    try {
      const accountPnls = targetAccounts.map((ta) => ({
        trade_account_id: ta.id,
        net_pnl_amount: Number(closePnls[ta.id]),
      }));

      const res = await fetch(`/api/trades/${trade.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "close_full",
          closed_at: parsedClosedIso,
          exit_price: parsedExit,
          mistake_tags: mistakeTags,
          exit_notes: exitNotes.trim() || null,
          account_pnls: accountPnls,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error || `Failed to save close details (${res.status})`);
        setBusy(false);
        return;
      }
      setTrade(json.trade);
      setBusy(false);
      router.refresh();
    } catch {
      setError("Network error while saving close details.");
      setBusy(false);
    }
  };

  const handlePartialSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const payload = {
        trade_account_id: pcTradeAccountId,
        closed_at: dhakaDateTimeInputToIso(pcClosedAtLocal),
        exit_price: Number(pcExitPrice),
        lot_size: Number(pcLotSize),
        net_pnl_amount: Number(pcNetPnl),
      };

      const res = editingPc
        ? await fetch(
            `/api/trades/${trade.id}/partial-closes/${editingPc.id}`,
            {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(payload),
            }
          )
        : await fetch(`/api/trades/${trade.id}/partial-closes`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          });

      const json = await res.json();
      if (!res.ok) {
        setError(json.error || "Failed to save partial close");
        setBusy(false);
        return;
      }
      setTrade(json.trade);
      setShowPartialForm(false);
      setEditingPc(null);
      setPcExitPrice("");
      setPcLotSize("");
      setPcNetPnl("");
      setBusy(false);
      router.refresh();
    } catch {
      setError("Network error while saving partial close.");
      setBusy(false);
    }
  };

  const handleDeletePartial = async (pcId: string) => {
    setError(null);
    setBusy(true);
    const res = await fetch(`/api/trades/${trade.id}/partial-closes/${pcId}`, {
      method: "DELETE",
    });
    const json = await res.json();
    if (!res.ok) {
      setError(json.error || "Failed to delete partial close");
      setBusy(false);
      return;
    }
    setTrade(json.trade);
    setBusy(false);
    router.refresh();
  };

  const handleDeleteTrade = async () => {
    setError(null);
    setBusy(true);
    const res = await fetch(`/api/trades/${trade.id}`, { method: "DELETE" });
    const json = await res.json();
    if (!res.ok) {
      setError(json.error || "Cannot delete trade");
      setBusy(false);
      return;
    }
    router.push("/trades");
    router.refresh();
  };

  const toChartItems = (phase: "open" | "close"): DraftChartItem[] =>
    trade.charts
      .filter((c) => c.phase === phase)
      .map((c) => ({
        localId: c.id,
        phase: c.phase,
        source_type: c.source_type,
        tradingview_url: c.tradingview_url,
        storage_path: c.storage_path,
        signed_url: c.signed_url,
        reason: c.reason ?? "",
        is_shared: c.is_shared,
      }));

  const handleToggleChartShare = async (
    item: DraftChartItem,
    wantShare: boolean
  ) => {
    if (wantShare) {
      setShareConfirmed(false);
      setShareModalItem(item);
      return;
    }
    setError(null);
    const res = await fetch(
      `/api/trades/${trade.id}/charts/${item.localId}/share`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ share: false }),
      }
    );
    if (!res.ok) {
      const json = await res.json();
      setError(json.error || "Failed to update chart sharing");
      return;
    }
    await reloadTrade();
  };

  const confirmShareChart = async () => {
    if (!shareModalItem || !shareConfirmed) return;
    setError(null);
    setBusy(true);
    const res = await fetch(
      `/api/trades/${trade.id}/charts/${shareModalItem.localId}/share`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          share: true,
          confirm_no_private_info: true,
        }),
      }
    );
    const json = await res.json();
    setBusy(false);
    if (!res.ok) {
      setError(json.error || "Failed to share chart");
      return;
    }
    setShareModalItem(null);
    await reloadTrade();
  };

  const addTradeChart = async (item: DraftChartItem) => {
    setError(null);
    const res = await fetch(`/api/trades/${trade.id}/charts`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        phase: item.phase,
        source_type: item.source_type,
        tradingview_url: item.tradingview_url,
        storage_path: item.storage_path,
        reason: item.reason || null,
      }),
    });
    const json = await res.json();
    if (!res.ok) {
      setError(json.error || "Could not add chart");
      return;
    }
    await reloadTrade();
  };

  const removeTradeChart = async (item: DraftChartItem) => {
    setError(null);
    const res = await fetch(`/api/trades/${trade.id}/charts/${item.localId}`, {
      method: "DELETE",
    });
    const json = await res.json();
    if (!res.ok) {
      setError(json.error || "Could not delete chart");
      return;
    }
    await reloadTrade();
  };

  const stratObj = strategies.find(
    (s) => s.id === trade.strategy_version?.strategy_id
  );
  const accById = new Map(accounts.map((a) => [a.id, a]));
  const taById = new Map(trade.trade_accounts.map((ta) => [ta.id, ta]));

  return (
    <div className="space-y-4 max-w-4xl">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <Link
            href="/trades"
            className="inline-flex items-center gap-1 text-xs text-[var(--muted)] hover:text-[var(--text)]"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Trades</span>
          </Link>
          <div className="flex flex-wrap items-center gap-2 mt-1">
            <h1 className="text-base font-semibold text-[var(--text)]">
              {trade.asset} {trade.direction.toUpperCase()}
            </h1>
            <span className="px-2 py-0.5 rounded-[4px] border border-[var(--border)] bg-[var(--subtle)] text-xs capitalize">
              {trade.status.replace("_", " ")}
            </span>
            {trade.edited_by_admin && (
              <span
                title={trade.admin_edit_reason ?? "Edited by Admin"}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[4px] border border-[var(--accent-border)] bg-[var(--accent-tint)] text-[var(--accent)] text-xs font-medium"
              >
                <Shield className="w-3 h-3" />
                <span>
                  Edited by Admin
                  {trade.admin_edit_reason ? ` (${trade.admin_edit_reason})` : ""}
                </span>
              </span>
            )}
            {trade.status !== "open" && (
              <span className={`text-sm font-semibold tabular ${rTextClass(trade.net_r)}`}>
                {formatSignedR(trade.net_r)}
                {trade.result ? ` (${trade.result})` : ""}
              </span>
            )}
          </div>
          <p className="text-xs text-[var(--muted)] tabular mt-0.5">
            Opened {formatDhakaDisplay(trade.opened_at)} ·{" "}
            {trade.strategy_version
              ? `${trade.strategy_version.name} v${trade.strategy_version.version_number}`
              : "No Strategy"}
            {stratObj?.is_archived ? " (Archived)" : ""}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          {entryEditable && (
            <>
              <button
                type="button"
                onClick={() => setEditingEntry((v) => !v)}
                className="px-2.5 py-1.5 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] font-medium inline-flex items-center gap-1"
              >
                <Edit3 className="w-3.5 h-3.5" />
                <span>{editingEntry ? "Cancel Edit" : "Edit Entry"}</span>
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={handleDeleteTrade}
                className="px-2.5 py-1.5 rounded-[4px] border border-[var(--border)] bg-[var(--subtle)] text-[var(--text-2)] hover:text-[var(--text)] inline-flex items-center gap-1"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Lock Countdowns & Flags */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
        <div className="border border-[var(--border)] bg-[var(--surface)] rounded-[6px] p-2.5 flex items-center justify-between">
          <span className="text-[var(--muted)]">Entry Lock</span>
          <CountdownBadge lockAt={trade.entry_lock_at} />
        </div>
        <div className="border border-[var(--border)] bg-[var(--surface)] rounded-[6px] p-2.5 flex items-center justify-between">
          <span className="text-[var(--muted)]">Close Lock</span>
          <CountdownBadge lockAt={trade.close_lock_at} />
        </div>
      </div>

      {(trade.is_rule_violation || trade.risk_limit_exceeded) && (
        <div className="border border-[var(--warn-border)] bg-[var(--warn-bg)] text-[var(--warn)] rounded-[6px] p-3 text-xs flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>
            {trade.is_rule_violation ? "Rule Violation flagged. " : ""}
            {trade.risk_limit_exceeded
              ? "Initial risk exceeded at least one account's max risk per trade limit."
              : ""}
          </span>
        </div>
      )}

      {error && (
        <div className="p-3 rounded-[4px] border border-[var(--warn-border)] bg-[var(--warn-bg)] text-[var(--warn)] text-xs flex items-start gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {/* Entry Edit Form OR Read-Only Summary */}
      {editingEntry && entryEditable ? (
        <form
          onSubmit={handleSaveEntry}
          className="border border-[var(--border)] bg-[var(--surface)] rounded-[6px] p-4 space-y-3 text-xs tabular"
        >
          <div className="font-semibold text-[var(--text)] border-b border-[var(--border-soft)] pb-2">
            Edit Entry Details (Unlocked)
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-[var(--muted)] mb-1">Asset</label>
              <input
                type="text"
                required
                value={entryAsset}
                onChange={(e) => setEntryAsset(e.target.value.toUpperCase())}
                className="w-full px-2.5 py-1.5 rounded-[4px] border border-[var(--border)] bg-[var(--surface)]"
              />
            </div>
            <div>
              <label className="block text-[var(--muted)] mb-1">Direction</label>
              <select
                value={entryDir}
                onChange={(e) => setEntryDir(e.target.value as TradeDirection)}
                className="w-full px-2.5 py-1.5 rounded-[4px] border border-[var(--border)] bg-[var(--surface)]"
              >
                <option value="buy">BUY</option>
                <option value="sell">SELL</option>
              </select>
            </div>
            <div>
              <label className="block text-[var(--muted)] mb-1">
                Opening Time (BST)
              </label>
              <input
                type="datetime-local"
                required
                value={entryOpenedLocal}
                onChange={(e) => setEntryOpenedLocal(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-[4px] border border-[var(--border)] bg-[var(--surface)]"
              />
            </div>
            <div>
              <label className="block text-[var(--muted)] mb-1">Entry Price</label>
              <input
                type="number"
                step="any"
                required
                value={entryPrice}
                onChange={(e) => setEntryPrice(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-[4px] border border-[var(--border)] bg-[var(--surface)]"
              />
            </div>
            <div>
              <label className="block text-[var(--muted)] mb-1">Stop Loss</label>
              <input
                type="number"
                step="any"
                value={stopLoss}
                onChange={(e) => setStopLoss(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-[4px] border border-[var(--border)] bg-[var(--surface)]"
              />
            </div>
            <div>
              <label className="block text-[var(--muted)] mb-1">Take Profit</label>
              <input
                type="number"
                step="any"
                value={takeProfit}
                onChange={(e) => setTakeProfit(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-[4px] border border-[var(--border)] bg-[var(--surface)]"
              />
            </div>
          </div>

          <div className="space-y-1.5 pt-2 border-t border-[var(--border-soft)]">
            <div className="font-medium text-[var(--text-2)]">
              Account Sizing &amp; Initial Risk
            </div>
            {trade.trade_accounts.map((ta) => (
              <div key={ta.id} className="grid grid-cols-3 gap-2 items-center">
                <span className="text-[var(--text)]">
                  {ta.account?.nickname ?? accById.get(ta.account_id)?.nickname}
                </span>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  value={entryAllocations[ta.account_id]?.lot_size ?? ""}
                  onChange={(e) =>
                    setEntryAllocations((prev) => ({
                      ...prev,
                      [ta.account_id]: {
                        ...prev[ta.account_id],
                        lot_size: e.target.value,
                      },
                    }))
                  }
                  className="px-2 py-1 rounded-[4px] border border-[var(--border)] bg-[var(--surface)]"
                  placeholder="Lots"
                />
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  value={
                    entryAllocations[ta.account_id]?.initial_risk_amount ?? ""
                  }
                  onChange={(e) =>
                    setEntryAllocations((prev) => ({
                      ...prev,
                      [ta.account_id]: {
                        ...prev[ta.account_id],
                        initial_risk_amount: e.target.value,
                      },
                    }))
                  }
                  className="px-2 py-1 rounded-[4px] border border-[var(--border)] bg-[var(--surface)]"
                  placeholder="Risk"
                />
              </div>
            ))}
          </div>

          {ruleChecks.length > 0 && (
            <div className="space-y-1 pt-2 border-t border-[var(--border-soft)]">
              <div className="font-medium text-[var(--text-2)]">Rule Checks</div>
              {ruleChecks.map((rule, idx) => (
                <label key={rule.rule_id} className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={rule.checked}
                    onChange={(e) => {
                      const next = [...ruleChecks];
                      next[idx] = { ...rule, checked: e.target.checked };
                      setRuleChecks(next);
                    }}
                    className="accent-[var(--accent)]"
                  />
                  <span>
                    {rule.text} ({rule.required ? "Required" : "Optional"})
                  </span>
                </label>
              ))}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-[var(--border-soft)]">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={riskFollowed}
                onChange={(e) => setRiskFollowed(e.target.checked)}
                className="accent-[var(--accent)]"
              />
              <span>Followed risk management</span>
            </label>
            <input
              type="text"
              value={emotionTag}
              onChange={(e) => setEmotionTag(e.target.value)}
              placeholder="Emotion tag"
              className="px-2.5 py-1.5 rounded-[4px] border border-[var(--border)] bg-[var(--surface)]"
            />
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setEditingEntry(false)}
              className="px-3 py-1.5 rounded-[4px] border border-[var(--border)]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="px-3 py-1.5 rounded-[4px] bg-[var(--accent)] text-[var(--accent-fg)] font-medium"
            >
              {busy ? "Saving..." : "Save Entry Changes"}
            </button>
          </div>
        </form>
      ) : (
        <div className="border border-[var(--border)] bg-[var(--surface)] rounded-[6px] p-4 space-y-3 text-xs tabular">
          <div className="flex items-center justify-between border-b border-[var(--border-soft)] pb-2">
            <span className="font-semibold text-[var(--text)]">
              Entry Snapshot
            </span>
            {!entryEditable && (
              <span className="inline-flex items-center gap-1 text-[var(--muted)]">
                <Lock className="w-3 h-3" />
                <span>Entry &amp; Initial Risk Fixed (Read-only)</span>
              </span>
            )}
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <div className="text-[var(--muted)]">Entry Price</div>
              <div className="font-medium text-[var(--text)]">{trade.entry_price}</div>
            </div>
            <div>
              <div className="text-[var(--muted)]">Stop Loss</div>
              <div className="font-medium text-[var(--text)]">
                {trade.stop_loss ?? "—"}
              </div>
            </div>
            <div>
              <div className="text-[var(--muted)]">Take Profit</div>
              <div className="font-medium text-[var(--text)]">
                {trade.take_profit ?? "—"}
              </div>
            </div>
            <div>
              <div className="text-[var(--muted)]">Total Initial Risk</div>
              <div className="font-medium text-[var(--text)]">
                {formatCurrency(trade.total_initial_risk_usd, "USD")}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-[var(--border-soft)]">
            <div>
              <div className="text-[var(--muted)]">Defined Edge</div>
              <div className="text-[var(--text)]">
                {trade.has_defined_edge ? "Yes" : "No"}
              </div>
            </div>
            <div>
              <div className="text-[var(--muted)]">Risk Followed</div>
              <div className="text-[var(--text)]">
                {trade.risk_followed ? "Yes" : "No"}
              </div>
            </div>
            <div>
              <div className="text-[var(--muted)]">Emotion</div>
              <div className="text-[var(--text)]">{trade.emotion_tag || "—"}</div>
            </div>
            <div>
              <div className="text-[var(--muted)]">Closed Net P&amp;L (USD)</div>
              <div
                className={`font-semibold ${pnlTextClass(
                  Number(trade.total_net_pnl_usd ?? 0)
                )}`}
              >
                {trade.total_net_pnl_usd !== null
                  ? formatSignedCurrency(trade.total_net_pnl_usd, "USD")
                  : "—"}
              </div>
            </div>
          </div>

          {trade.rule_checks.length > 0 && (
            <div className="pt-2 border-t border-[var(--border-soft)] space-y-1">
              <div className="font-medium text-[var(--text-2)]">
                Checklist Rules
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                {trade.rule_checks.map((r) => (
                  <div
                    key={r.rule_id}
                    className="px-2 py-1 rounded-[3px] bg-[var(--subtle)] flex items-center justify-between"
                  >
                    <span className={r.checked ? "text-[var(--text)]" : "text-[var(--muted)]"}>
                      {r.checked ? "✓" : "○"} {r.text}
                    </span>
                    <span className="text-[11px] text-[var(--muted)]">
                      {r.required ? "Req" : "Opt"}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Per-Account Allocations Table */}
      <div className="border border-[var(--border)] bg-[var(--surface)] rounded-[6px] overflow-hidden text-xs tabular">
        <div className="px-3.5 py-2 bg-[var(--subtle)] border-b border-[var(--border-soft)] font-semibold text-[var(--text)]">
          Accounts Breakdown
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead className="border-b border-[var(--border-soft)] text-[var(--muted)]">
              <tr>
                <th className="px-3 py-1.5 font-medium">Account</th>
                <th className="px-2 py-1.5 font-medium">Lots (Rem)</th>
                <th className="px-2 py-1.5 font-medium">Initial Risk</th>
                <th className="px-2 py-1.5 font-medium">Risk %</th>
                <th className="px-2 py-1.5 font-medium">Status</th>
                <th className="px-3 py-1.5 font-medium text-right">Net P&amp;L</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-soft)]">
              {trade.trade_accounts.map((ta) => {
                const ccy = ta.account?.currency ?? "USD";
                return (
                  <tr key={ta.id}>
                    <td className="px-3 py-2 font-medium text-[var(--text)]">
                      {ta.account?.nickname ?? "Account"}
                    </td>
                    <td className="px-2 py-2 text-[var(--text-2)]">
                      {ta.lot_size} ({ta.remaining_lot_size} open)
                    </td>
                    <td className="px-2 py-2 text-[var(--text)]">
                      {formatCurrency(ta.initial_risk_amount, ccy)}
                    </td>
                    <td className="px-2 py-2">
                      <span className={ta.exceeds_account_limit ? "text-[var(--warn)] font-medium" : "text-[var(--text-2)]"}>
                        {Number(ta.risk_percent).toFixed(2)}%
                      </span>
                    </td>
                    <td className="px-2 py-2 capitalize text-[var(--text-2)]">
                      {ta.status.replace("_", " ")}
                    </td>
                    <td
                      className={`px-3 py-2 text-right font-semibold ${pnlTextClass(
                        Number(ta.net_pnl_amount ?? 0)
                      )}`}
                    >
                      {ta.net_pnl_amount !== null
                        ? formatSignedCurrency(ta.net_pnl_amount, ccy)
                        : "—"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Partial Closes Section */}
      <div className="border border-[var(--border)] bg-[var(--surface)] rounded-[6px] p-3.5 space-y-3 text-xs tabular">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="font-semibold text-[var(--text)]">
              Partial Closes ({trade.partial_closes.length})
            </div>
            <div className="text-[11px] text-[var(--muted)]">
              Each partial close follows the 23:59:59 / 02:00 BST edit lock individually.
            </div>
          </div>
          {hasRemainingLots && (
            <button
              type="button"
              onClick={() => {
                setEditingPc(null);
                setPcClosedAtLocal(toDhakaDateTimeInput());
                setPcExitPrice("");
                setPcLotSize("");
                setPcNetPnl("");
                setShowPartialForm((v) => !v);
              }}
              className="px-2.5 py-1.5 rounded-[4px] border border-[var(--border)] bg-[var(--subtle)] text-[var(--text)] font-medium inline-flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Partial Close</span>
            </button>
          )}
        </div>

        {showPartialForm && (
          <form
            onSubmit={handlePartialSubmit}
            className="p-3 rounded-[4px] border border-[var(--border)] bg-[var(--subtle)] space-y-2.5"
          >
            <div className="font-medium text-[var(--text)]">
              {editingPc ? "Edit Partial Close" : "New Partial Close"}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-5 gap-2">
              <select
                disabled={Boolean(editingPc)}
                value={pcTradeAccountId}
                onChange={(e) => setPcTradeAccountId(e.target.value)}
                className="px-2 py-1.5 rounded-[4px] border border-[var(--border)] bg-[var(--surface)]"
              >
                {trade.trade_accounts.map((ta) => (
                  <option key={ta.id} value={ta.id}>
                    {ta.account?.nickname} ({ta.remaining_lot_size}L rem)
                  </option>
                ))}
              </select>
              <input
                type="datetime-local"
                required
                value={pcClosedAtLocal}
                onChange={(e) => setPcClosedAtLocal(e.target.value)}
                className="px-2 py-1.5 rounded-[4px] border border-[var(--border)] bg-[var(--surface)]"
              />
              <input
                type="number"
                step="any"
                required
                placeholder="Exit Price"
                value={pcExitPrice}
                onChange={(e) => setPcExitPrice(e.target.value)}
                className="px-2 py-1.5 rounded-[4px] border border-[var(--border)] bg-[var(--surface)]"
              />
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                placeholder="Lots"
                value={pcLotSize}
                onChange={(e) => setPcLotSize(e.target.value)}
                className="px-2 py-1.5 rounded-[4px] border border-[var(--border)] bg-[var(--surface)]"
              />
              <input
                type="number"
                step="0.01"
                required
                placeholder="Net P&L"
                value={pcNetPnl}
                onChange={(e) => setPcNetPnl(e.target.value)}
                className="px-2 py-1.5 rounded-[4px] border border-[var(--border)] bg-[var(--surface)]"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setShowPartialForm(false);
                  setEditingPc(null);
                }}
                className="px-2.5 py-1 rounded-[4px] border border-[var(--border)] bg-[var(--surface)]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="px-3 py-1 rounded-[4px] bg-[var(--accent)] text-[var(--accent-fg)] font-medium"
              >
                {busy ? "Saving..." : "Save Partial"}
              </button>
            </div>
          </form>
        )}

        {trade.partial_closes.length > 0 && (
          <div className="divide-y divide-[var(--border-soft)] border border-[var(--border-soft)] rounded-[4px]">
            {trade.partial_closes.map((pc) => {
              const ta = taById.get(pc.trade_account_id);
              const ccy = ta?.account?.currency ?? "USD";
              const pcEditable = isEditableAtTime(pc.close_lock_at, nowTick);
              return (
                <div
                  key={pc.id}
                  className="p-2.5 flex flex-wrap items-center justify-between gap-2"
                >
                  <div>
                    <div className="font-medium text-[var(--text)]">
                      {ta?.account?.nickname ?? "Account"} · {pc.lot_size} lots @{" "}
                      {pc.exit_price}
                    </div>
                    <div className="text-[11px] text-[var(--muted)]">
                      {formatDhakaDisplay(pc.closed_at)}
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <span
                      className={`font-semibold ${pnlTextClass(
                        Number(pc.net_pnl_amount)
                      )}`}
                    >
                      {formatSignedCurrency(pc.net_pnl_amount, ccy)}
                    </span>
                    <CountdownBadge lockAt={pc.close_lock_at} />
                    {pcEditable && (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingPc(pc);
                            setPcTradeAccountId(pc.trade_account_id);
                            setPcClosedAtLocal(toDhakaDateTimeInput(pc.closed_at));
                            setPcExitPrice(String(pc.exit_price));
                            setPcLotSize(String(pc.lot_size));
                            setPcNetPnl(String(pc.net_pnl_amount));
                            setShowPartialForm(true);
                          }}
                          className="p-1 text-[var(--muted)] hover:text-[var(--text)]"
                          title="Edit partial close"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeletePartial(pc.id)}
                          className="p-1 text-[var(--muted)] hover:text-[var(--text)]"
                          title="Delete partial close"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Full Close / Close Remaining Form */}
      {(hasRemainingLots || (trade.status === "closed" && closeEditable && trade.partial_closes.length === 0)) && (
        <form
          onSubmit={handleFullClose}
          noValidate
          className="border border-[var(--border)] bg-[var(--surface)] rounded-[6px] p-4 space-y-3 text-xs tabular"
        >
          <div className="font-semibold text-[var(--text)] border-b border-[var(--border-soft)] pb-2">
            {trade.partial_closes.length > 0
              ? "Close Remaining Position"
              : trade.status === "closed"
              ? "Edit Close Details (Unlocked)"
              : "Close Trade"}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-[var(--muted)]">Closing Time (BST) *</label>
                <button
                  type="button"
                  onClick={() => setClosedAtLocal(getServerNowDhakaInput())}
                  className="text-[11px] text-[var(--accent)] hover:underline"
                >
                  Now
                </button>
              </div>
              <input
                type="datetime-local"
                required
                value={closedAtLocal}
                onChange={(e) => setClosedAtLocal(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-[4px] border border-[var(--border)] bg-[var(--surface)]"
              />
            </div>
            <div>
              <label className="block text-[var(--muted)] mb-1">
                Exit Price *
              </label>
              <input
                type="number"
                step="any"
                min="0.00000001"
                required
                value={exitPrice}
                onChange={(e) => setExitPrice(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-[4px] border border-[var(--border)] bg-[var(--surface)]"
              />
            </div>
          </div>

          <div className="space-y-2">
            <div className="font-medium text-[var(--text-2)]">
              Net Profit or Loss per Account (after commission &amp; swap) *
            </div>
            {(trade.partial_closes.length > 0
              ? trade.trade_accounts.filter((ta) => Number(ta.remaining_lot_size) > 0)
              : trade.trade_accounts
            ).map((ta) => (
              <div key={ta.id} className="flex items-center justify-between gap-2">
                <span className="text-[var(--text)]">
                  {ta.account?.nickname} ({ta.account?.currency ?? "USD"}) ·{" "}
                  {trade.partial_closes.length > 0
                    ? `${ta.remaining_lot_size}L remaining`
                    : `${ta.lot_size}L`}
                </span>
                <input
                  type="number"
                  step="any"
                  required
                  value={closePnls[ta.id] ?? ""}
                  onChange={(e) =>
                    setClosePnls((prev) => ({ ...prev, [ta.id]: e.target.value }))
                  }
                  placeholder="Net P&L"
                  className="w-40 px-2.5 py-1.5 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] text-right"
                />
              </div>
            ))}
          </div>

          <div className="space-y-1.5">
            <label className="block text-[var(--muted)]">Mistake Tags</label>
            <div className="flex flex-wrap gap-1.5">
              {MISTAKE_TAGS.map((tag) => {
                const active = mistakeTags.includes(tag);
                return (
                  <button
                    key={tag}
                    type="button"
                    onClick={() =>
                      setMistakeTags((prev) =>
                        active ? prev.filter((t) => t !== tag) : [...prev, tag]
                      )
                    }
                    className={`px-2 py-1 rounded-[4px] border text-[11px] ${
                      active
                        ? "border-[var(--warn-border)] bg-[var(--warn-bg)] text-[var(--warn)] font-medium"
                        : "border-[var(--border)] bg-[var(--subtle)] text-[var(--text-2)]"
                    }`}
                  >
                    {tag}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label className="block text-[var(--muted)] mb-1">Exit Notes</label>
            <textarea
              rows={2}
              value={exitNotes}
              onChange={(e) => setExitNotes(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-[4px] border border-[var(--border)] bg-[var(--surface)]"
            />
          </div>

          {error && (
            <div className="p-2.5 rounded-[4px] border border-[var(--loss-border)] bg-[var(--loss-bg)] text-[var(--loss)] flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={busy}
              className="px-4 py-2 rounded-[4px] bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] font-medium"
            >
              {busy ? "Saving..." : "Save Close Details"}
            </button>
          </div>
        </form>
      )}

      {/* Charts (Open & Close phases obey their own edit locks) */}
      <ChartAttachments
        phase="open"
        tradeId={trade.id}
        items={toChartItems("open")}
        locked={!entryEditable}
        onAdd={addTradeChart}
        onRemove={removeTradeChart}
        onToggleShare={handleToggleChartShare}
      />

      <ChartAttachments
        phase="close"
        tradeId={trade.id}
        items={toChartItems("close")}
        locked={!closeEditable}
        onAdd={addTradeChart}
        onRemove={removeTradeChart}
        onToggleShare={handleToggleChartShare}
      />

      {shareModalItem && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="w-full max-w-md border border-[var(--border)] bg-[var(--surface)] rounded-[6px] p-5 space-y-3.5 text-xs">
            <h2 className="text-sm font-semibold text-[var(--text)]">
              Confirm Public Screenshot Sharing
            </h2>
            <p className="text-[var(--text-2)] leading-relaxed">
              Screenshots and their reasons are private by default. Before making this screenshot visible on your public profile, confirm it does not reveal any hidden account details. Anyone holding a link can open it.
            </p>
            <label className="flex items-start gap-2 p-2.5 rounded-[4px] border border-[var(--border)] bg-[var(--subtle)] cursor-pointer">
              <input
                type="checkbox"
                checked={shareConfirmed}
                onChange={(e) => setShareConfirmed(e.target.checked)}
                className="mt-0.5 accent-[var(--accent)]"
              />
              <span className="text-[var(--text)]">
                I confirm this screenshot and its reason show NO lot size, money amount, broker/firm name, or strategy name.
              </span>
            </label>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShareModalItem(null)}
                className="px-3 py-1.5 rounded-[4px] border border-[var(--border)] text-[var(--text-2)]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!shareConfirmed || busy}
                onClick={confirmShareChart}
                className="px-3 py-1.5 rounded-[4px] bg-[var(--accent)] text-[var(--accent-fg)] font-medium disabled:opacity-50"
              >
                {busy ? "Sharing..." : "Share Screenshot"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
