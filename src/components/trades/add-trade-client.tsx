"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  AlertTriangle,
  Check,
  Clock,
  RotateCcw,
} from "lucide-react";
import { computeTradeLockAt, formatCountdown } from "@/lib/time/dhaka";
import {
  computeMultiAccountR,
  computeRuleViolation,
  computeTradeResult,
  dhakaDateTimeInputToIso,
  formatSignedR,
  rTextClass,
  toDhakaDateTimeInput,
} from "@/lib/trades/calculations";
import { formatCurrency } from "@/lib/format";
import { evaluateDailyLimitWarnings } from "@/lib/tools/calculations";
import type {
  AccountWithEstimates,
  Profile,
  StrategyWithVersions,
  TradeDirection,
  TradeDraft,
  TradeRuleCheck,
} from "@/lib/types/database";
import { ChartAttachments, type DraftChartItem } from "./chart-attachments";

const COMMON_ASSETS = ["XAUUSD", "EURUSD", "GBPUSD", "NAS100", "US30", "USDJPY"];
const EMOTION_TAGS = ["Calm", "Focused", "Confident", "FOMO", "Hesitant", "Revenge"];
const MISTAKE_TAGS = [
  "Early Entry",
  "Late Entry",
  "Oversized",
  "Moved SL",
  "Early Exit",
  "Chased Price",
];

interface AccountAllocationState {
  lotSize: string;
  riskAmount: string;
  netPnlAmount: string;
}

export function AddTradeClient({
  profile,
  accounts,
  strategies,
  initialDraft,
  recentAssets,
  todaysOpenedCount = 0,
  todaysClosedR = 0,
  serverNowIso,
}: {
  profile: Profile;
  accounts: AccountWithEstimates[];
  strategies: StrategyWithVersions[];
  initialDraft: TradeDraft | null;
  recentAssets: string[];
  todaysOpenedCount?: number;
  todaysClosedR?: number;
  serverNowIso?: string;
}) {
  const [mountMs] = useState<number>(() => Date.now());
  const clockOffsetMs = serverNowIso ? Date.parse(serverNowIso) - mountMs : 0;
  const getServerNowDhakaInput = () =>
    toDhakaDateTimeInput(new Date(Date.now() + clockOffsetMs));
  const initialServerDhakaInput = toDhakaDateTimeInput(
    serverNowIso ? new Date(serverNowIso) : new Date()
  );
  const dailyWarnings = useMemo(
    () =>
      evaluateDailyLimitWarnings({
        tradesOpenedToday: todaysOpenedCount,
        closedNetRToday: todaysClosedR,
        maxTrades: profile.daily_max_trades,
        maxLossR: profile.daily_max_loss_r,
      }),
    [todaysOpenedCount, todaysClosedR, profile.daily_max_trades, profile.daily_max_loss_r]
  );
  const router = useRouter();
  const activeStrategies = useMemo(
    () => strategies.filter((s) => !s.is_archived && s.current_version),
    [strategies]
  );

  const defaultSelectedAccounts = useMemo(() => {
    const validIds = new Set(
      accounts.filter((a) => !a.is_breached).map((a) => a.id)
    );
    const remembered = (profile.last_account_ids ?? []).filter((id) =>
      validIds.has(id)
    );
    if (remembered.length > 0) return remembered;
    const firstActive = accounts.find((a) => !a.is_breached);
    return firstActive ? [firstActive.id] : [];
  }, [accounts, profile.last_account_ids]);

  const defaultStrategy = useMemo(() => {
    if (!profile.last_strategy_id) return null;
    return (
      activeStrategies.find((s) => s.id === profile.last_strategy_id) ?? null
    );
  }, [activeStrategies, profile.last_strategy_id]);

  const makeRuleChecks = (strat: StrategyWithVersions | null): TradeRuleCheck[] => {
    if (!strat?.current_version) return [];
    return strat.current_version.rules.map((r) => ({
      rule_id: r.id,
      text: r.text,
      required: r.required,
      checked: false,
    }));
  };

  const draftData = (initialDraft?.payload ?? null) as Record<string, unknown> | null;

  const [stepTab, setStepTab] = useState<"open" | "close">("open");
  const [selectedAccountIds, setSelectedAccountIds] = useState<string[]>(() => {
    const validIds = new Set(accounts.map((a) => a.id));
    if (Array.isArray(draftData?.selectedAccountIds)) {
      const filtered = (draftData.selectedAccountIds as string[]).filter((id) =>
        validIds.has(id)
      );
      if (filtered.length > 0) return filtered;
    }
    return defaultSelectedAccounts;
  });
  const [allocations, setAllocations] = useState<
    Record<string, AccountAllocationState>
  >(() => {
    if (
      draftData?.allocations &&
      typeof draftData.allocations === "object"
    ) {
      return draftData.allocations as Record<string, AccountAllocationState>;
    }
    return {};
  });

  const [asset, setAsset] = useState<string>(
    typeof draftData?.asset === "string"
      ? draftData.asset
      : profile.last_asset || "XAUUSD"
  );
  const [direction, setDirection] = useState<TradeDirection>(
    draftData?.direction === "sell" ? "sell" : "buy"
  );
  const [openedAtLocal, setOpenedAtLocal] = useState<string>(
    typeof draftData?.openedAtLocal === "string"
      ? draftData.openedAtLocal
      : initialServerDhakaInput
  );

  const [selectedStrategyId, setSelectedStrategyId] = useState<string>(() => {
    if (typeof draftData?.selectedStrategyId === "string") {
      return draftData.selectedStrategyId;
    }
    return defaultStrategy?.id ?? "";
  });

  const selectedStrategy = useMemo(
    () => activeStrategies.find((s) => s.id === selectedStrategyId) ?? null,
    [activeStrategies, selectedStrategyId]
  );

  const [ruleChecks, setRuleChecks] = useState<TradeRuleCheck[]>(() => {
    if (Array.isArray(draftData?.ruleChecks)) {
      return draftData.ruleChecks as TradeRuleCheck[];
    }
    return makeRuleChecks(defaultStrategy);
  });

  const [hasDefinedEdge, setHasDefinedEdge] = useState<boolean>(() => {
    if (typeof draftData?.hasDefinedEdge === "boolean") {
      return selectedStrategyId ? draftData.hasDefinedEdge : false;
    }
    return defaultStrategy?.current_version?.has_backtested_edge ?? false;
  });

  const [entryPrice, setEntryPrice] = useState<string>(
    typeof draftData?.entryPrice === "string" ? draftData.entryPrice : ""
  );
  const [stopLoss, setStopLoss] = useState<string>(
    typeof draftData?.stopLoss === "string" ? draftData.stopLoss : ""
  );
  const [takeProfit, setTakeProfit] = useState<string>(
    typeof draftData?.takeProfit === "string" ? draftData.takeProfit : ""
  );
  const [riskFollowed, setRiskFollowed] = useState<boolean>(
    typeof draftData?.riskFollowed === "boolean"
      ? draftData.riskFollowed
      : profile.default_risk_followed ?? true
  );
  const [emotionTag, setEmotionTag] = useState<string>(
    typeof draftData?.emotionTag === "string" ? draftData.emotionTag : ""
  );
  const [openCharts, setOpenCharts] = useState<DraftChartItem[]>(
    Array.isArray(draftData?.openCharts)
      ? (draftData.openCharts as DraftChartItem[])
      : []
  );

  // Close Step (optional immediate close)
  const [includeCloseNow, setIncludeCloseNow] = useState<boolean>(
    Boolean(draftData?.includeCloseNow)
  );
  const [closedAtLocal, setClosedAtLocal] = useState<string>(
    typeof draftData?.closedAtLocal === "string"
      ? draftData.closedAtLocal
      : initialServerDhakaInput
  );
  const [exitPrice, setExitPrice] = useState<string>(
    typeof draftData?.exitPrice === "string" ? draftData.exitPrice : ""
  );
  const [mistakeTags, setMistakeTags] = useState<string[]>(
    Array.isArray(draftData?.mistakeTags)
      ? (draftData.mistakeTags as string[])
      : []
  );
  const [exitNotes, setExitNotes] = useState<string>(
    typeof draftData?.exitNotes === "string" ? draftData.exitNotes : ""
  );
  const [closeCharts, setCloseCharts] = useState<DraftChartItem[]>(
    Array.isArray(draftData?.closeCharts)
      ? (draftData.closeCharts as DraftChartItem[])
      : []
  );

  const [draftSavedAt, setDraftSavedAt] = useState<string | null>(
    initialDraft?.updated_at ?? null
  );
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const submitErrorRef = useRef<HTMLDivElement | null>(null);

  // Debounced DB + localStorage autosave
  const skipFirstAutosave = useRef(true);
  useEffect(() => {
    if (skipFirstAutosave.current) {
      skipFirstAutosave.current = false;
      return;
    }

    const payload = {
      selectedAccountIds,
      allocations,
      asset,
      direction,
      openedAtLocal,
      selectedStrategyId,
      ruleChecks,
      hasDefinedEdge,
      entryPrice,
      stopLoss,
      takeProfit,
      riskFollowed,
      emotionTag,
      openCharts,
      includeCloseNow,
      closedAtLocal,
      exitPrice,
      mistakeTags,
      exitNotes,
      closeCharts,
    };

    try {
      localStorage.setItem("ledger_open_trade_draft", JSON.stringify(payload));
    } catch {
      // Ignore quota errors
    }

    const timer = setTimeout(async () => {
      try {
        const res = await fetch("/api/trades/draft", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ trade_id: null, payload }),
        });
        if (res.ok) {
          setDraftSavedAt(new Date().toISOString());
        }
      } catch {
        // Offline fallback kept in localStorage
      }
    }, 650);

    return () => clearTimeout(timer);
  }, [
    selectedAccountIds,
    allocations,
    asset,
    direction,
    openedAtLocal,
    selectedStrategyId,
    ruleChecks,
    hasDefinedEdge,
    entryPrice,
    stopLoss,
    takeProfit,
    riskFollowed,
    emotionTag,
    openCharts,
    includeCloseNow,
    closedAtLocal,
    exitPrice,
    mistakeTags,
    exitNotes,
    closeCharts,
  ]);

  const handleStrategySelect = (strategyId: string) => {
    setSelectedStrategyId(strategyId);
    if (!strategyId) {
      setRuleChecks([]);
      setHasDefinedEdge(false);
      return;
    }
    const found = activeStrategies.find((s) => s.id === strategyId) ?? null;
    setRuleChecks(makeRuleChecks(found));
    setHasDefinedEdge(found?.current_version?.has_backtested_edge ?? false);
  };

  const toggleAccount = (accountId: string) => {
    setSelectedAccountIds((prev) =>
      prev.includes(accountId)
        ? prev.filter((id) => id !== accountId)
        : [...prev, accountId]
    );
  };

  const updateAllocation = (
    accountId: string,
    field: keyof AccountAllocationState,
    val: string
  ) => {
    setAllocations((prev) => ({
      ...prev,
      [accountId]: {
        lotSize: prev[accountId]?.lotSize ?? "",
        riskAmount: prev[accountId]?.riskAmount ?? "",
        netPnlAmount: prev[accountId]?.netPnlAmount ?? "",
        [field]: val,
      },
    }));
  };

  const clearDraft = async () => {
    setEntryPrice("");
    setStopLoss("");
    setTakeProfit("");
    setEmotionTag("");
    setOpenCharts([]);
    setIncludeCloseNow(false);
    setExitPrice("");
    setMistakeTags([]);
    setExitNotes("");
    setCloseCharts([]);
    setAllocations({});
    setOpenedAtLocal(getServerNowDhakaInput());
    setClosedAtLocal(getServerNowDhakaInput());
    setDraftSavedAt(null);
    try {
      localStorage.removeItem("ledger_open_trade_draft");
      await fetch("/api/trades/draft", { method: "DELETE" });
    } catch {
      // Ignore
    }
  };

  const accountMap = useMemo(
    () => new Map(accounts.map((a) => [a.id, a])),
    [accounts]
  );

  const totalInitialRiskUsd = useMemo(() => {
    let sum = 0;
    for (const id of selectedAccountIds) {
      const acc = accountMap.get(id);
      const amt = Number(allocations[id]?.riskAmount || 0);
      if (acc && amt > 0) {
        sum += amt * Number(acc.usd_conversion_rate);
      }
    }
    return sum;
  }, [selectedAccountIds, allocations, accountMap]);

  const totalImmediatePnlUsd = useMemo(() => {
    let sum = 0;
    for (const id of selectedAccountIds) {
      const acc = accountMap.get(id);
      const pnl = Number(allocations[id]?.netPnlAmount);
      if (acc && allocations[id]?.netPnlAmount !== "" && Number.isFinite(pnl)) {
        sum += pnl * Number(acc.usd_conversion_rate);
      }
    }
    return sum;
  }, [selectedAccountIds, allocations, accountMap]);

  const previewR = includeCloseNow
    ? computeMultiAccountR(totalImmediatePnlUsd, totalInitialRiskUsd)
    : null;
  const previewResult = computeTradeResult(previewR);

  const isRuleViolation = computeRuleViolation(
    selectedStrategy?.current_version?.id ?? null,
    ruleChecks
  );

  const entryLockPreview = useMemo(() => {
    try {
      const iso = dhakaDateTimeInputToIso(openedAtLocal);
      const lock = computeTradeLockAt(new Date(iso));
      const rem = lock.getTime() - Date.now();
      return rem > 0 ? `${formatCountdown(rem)} until lock` : "Already past lock";
    } catch {
      return "";
    }
  }, [openedAtLocal]);

  const quickAssets = useMemo(() => {
    const merged = new Set([
      ...(profile.last_asset ? [profile.last_asset] : []),
      ...recentAssets,
      ...COMMON_ASSETS,
    ]);
    return Array.from(merged).slice(0, 7);
  }, [profile.last_asset, recentAssets]);

  const showFormError = (msg: string, tab?: "open" | "close") => {
    setError(msg);
    if (tab) setStepTab(tab);
    setTimeout(() => {
      submitErrorRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "nearest",
      });
    }, 30);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (selectedAccountIds.length === 0) {
      showFormError("Select at least one account.", "open");
      return;
    }

    if (!asset.trim()) {
      showFormError("Enter an asset symbol (e.g. XAUUSD).", "open");
      return;
    }

    if (!openedAtLocal) {
      showFormError("Enter a valid opening time.", "open");
      return;
    }
    const parsedOpenedIso = dhakaDateTimeInputToIso(openedAtLocal);
    if (Number.isNaN(new Date(parsedOpenedIso).getTime())) {
      showFormError("Enter a valid opening time.", "open");
      return;
    }

    const parsedEntry = Number(entryPrice);
    if (!Number.isFinite(parsedEntry) || parsedEntry <= 0) {
      showFormError("Enter a valid entry price.", "open");
      return;
    }

    if (stopLoss.trim()) {
      const sl = Number(stopLoss);
      if (!Number.isFinite(sl) || sl <= 0) {
        showFormError("Stop loss must be greater than 0 (or leave blank).", "open");
        return;
      }
    }
    if (takeProfit.trim()) {
      const tp = Number(takeProfit);
      if (!Number.isFinite(tp) || tp <= 0) {
        showFormError("Take profit must be greater than 0 (or leave blank).", "open");
        return;
      }
    }

    const accountPayload: Array<{
      account_id: string;
      lot_size: number;
      initial_risk_amount: number;
    }> = [];

    for (const accId of selectedAccountIds) {
      const alloc = allocations[accId];
      const lot = Number(alloc?.lotSize);
      const risk = Number(alloc?.riskAmount);
      const acc = accountMap.get(accId);
      if (!Number.isFinite(lot) || lot <= 0 || !Number.isFinite(risk) || risk <= 0) {
        showFormError(
          `Enter lot size and risk amount for ${acc?.nickname ?? "every selected account"}.`,
          "open"
        );
        return;
      }
      accountPayload.push({
        account_id: accId,
        lot_size: lot,
        initial_risk_amount: risk,
      });
    }

    let immediateClosePayload = null;
    if (includeCloseNow) {
      if (!closedAtLocal) {
        showFormError("Enter a valid closing time for the Close step.", "close");
        return;
      }
      const parsedClosedIso = dhakaDateTimeInputToIso(closedAtLocal);
      const closedMs = new Date(parsedClosedIso).getTime();
      const openedMs = new Date(parsedOpenedIso).getTime();
      if (Number.isNaN(closedMs)) {
        showFormError("Enter a valid closing time for the Close step.", "close");
        return;
      }
      if (closedMs < openedMs) {
        showFormError("Closing time cannot be before opening time.", "close");
        return;
      }

      const parsedExit = Number(exitPrice);
      if (!Number.isFinite(parsedExit) || parsedExit <= 0) {
        showFormError("Enter a valid exit price for the Close step.", "close");
        return;
      }

      const pnls = [];
      for (const accId of selectedAccountIds) {
        const raw = allocations[accId]?.netPnlAmount;
        const val = Number(raw);
        if (raw === undefined || String(raw).trim() === "" || !Number.isFinite(val)) {
          const acc = accountMap.get(accId);
          showFormError(
            `Enter net profit or loss for ${acc?.nickname ?? "every selected account"}.`,
            "close"
          );
          return;
        }
        pnls.push({ account_id: accId, net_pnl_amount: val });
      }
      immediateClosePayload = {
        closed_at: parsedClosedIso,
        exit_price: parsedExit,
        mistake_tags: mistakeTags,
        exit_notes: exitNotes.trim() || null,
        account_pnls: pnls,
        charts: closeCharts.map((c) => ({
          phase: "close" as const,
          source_type: c.source_type,
          tradingview_url: c.tradingview_url,
          storage_path: c.storage_path,
          reason: c.reason || null,
        })),
      };
    }

    setSaving(true);
    try {
      const res = await fetch("/api/trades", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          asset: asset.trim().toUpperCase(),
          direction,
          opened_at: parsedOpenedIso,
          entry_price: parsedEntry,
          stop_loss: stopLoss.trim() ? Number(stopLoss) : null,
          take_profit: takeProfit.trim() ? Number(takeProfit) : null,
          strategy_version_id: selectedStrategy?.current_version?.id ?? null,
          rule_checks: ruleChecks,
          has_defined_edge: selectedStrategy ? hasDefinedEdge : false,
          risk_followed: riskFollowed,
          emotion_tag: emotionTag.trim() || null,
          accounts: accountPayload,
          charts: openCharts.map((c) => ({
            phase: "open" as const,
            source_type: c.source_type,
            tradingview_url: c.tradingview_url,
            storage_path: c.storage_path,
            reason: c.reason || null,
          })),
          immediate_close: immediateClosePayload,
        }),
      });

      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.trade?.id) {
        const errMsg = String(json?.error || `Failed to save trade (${res.status})`);
        const lower = errMsg.toLowerCase();
        const targetTab: "open" | "close" | undefined =
          lower.includes("closing") || lower.includes("exit")
            ? "close"
            : lower.includes("opening") ||
              lower.includes("entry") ||
              lower.includes("account") ||
              lower.includes("strategy") ||
              lower.includes("stop loss") ||
              lower.includes("take profit")
            ? "open"
            : undefined;
        showFormError(errMsg, targetTab);
        setSaving(false);
        return;
      }

      try {
        localStorage.removeItem("ledger_open_trade_draft");
      } catch {
        // Ignore
      }

      router.push(`/trades/${json.trade.id}`);
      router.refresh();
    } catch {
      showFormError("Network error while saving trade.");
      setSaving(false);
    }
  };

  if (accounts.length === 0) {
    return (
      <div className="border border-[var(--border)] bg-[var(--surface)] rounded-[6px] p-8 text-center space-y-2 max-w-lg mx-auto">
        <div className="text-sm font-medium text-[var(--text)]">
          Add an account before logging trades
        </div>
        <p className="text-xs text-[var(--muted)]">
          Trades require at least one Prop Firm or Personal Broker account to track risk percent and net results.
        </p>
        <Link
          href="/accounts?new=1"
          className="inline-block mt-1 px-3 py-1.5 rounded-[4px] bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-medium"
        >
          Add Account
        </Link>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4 max-w-3xl">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-base font-semibold text-[var(--text)]">
            Add Trade
          </h1>
          <p className="text-xs text-[var(--muted)]">
            Prefilled with your last account, asset, and strategy. Autosaved as you type.
          </p>
        </div>

        <div className="flex items-center gap-2 text-xs">
          {draftSavedAt && (
            <span className="text-[var(--muted)] tabular">
              Draft saved
            </span>
          )}
          <button
            type="button"
            onClick={clearDraft}
            className="px-2.5 py-1 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text-2)] inline-flex items-center gap-1"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Reset</span>
          </button>
        </div>
      </div>

      {/* Step Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] pb-2.5 text-xs">
        <div className="inline-flex rounded-[4px] border border-[var(--border)] bg-[var(--subtle)] p-0.5">
          <button
            type="button"
            onClick={() => setStepTab("open")}
            className={`px-3 py-1.5 rounded-[3px] font-medium ${
              stepTab === "open"
                ? "bg-[var(--surface)] text-[var(--text)] border border-[var(--border)]"
                : "text-[var(--muted)]"
            }`}
          >
            1. Open Step
          </button>
          <button
            type="button"
            onClick={() => setStepTab("close")}
            className={`px-3 py-1.5 rounded-[3px] font-medium ${
              stepTab === "close"
                ? "bg-[var(--surface)] text-[var(--text)] border border-[var(--border)]"
                : "text-[var(--muted)]"
            }`}
          >
            2. Close Step {includeCloseNow ? "(Included)" : "(Optional)"}
          </button>
        </div>

        <span className="text-[var(--muted)] tabular inline-flex items-center gap-1">
          <Clock className="w-3.5 h-3.5" />
          <span>{entryLockPreview}</span>
        </span>
      </div>

      {(dailyWarnings.tradesReached || dailyWarnings.lossRReached) && (
        <div className="p-3 rounded-[4px] border border-[var(--warn-border)] bg-[var(--warn-bg)] text-[var(--warn)] text-xs space-y-1">
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold inline-flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>Daily Limit Warning (Trade Logging Still Allowed)</span>
            </span>
            <Link href="/tools" className="underline text-[11px]">
              Edit Limits
            </Link>
          </div>
          {dailyWarnings.tradesReached && (
            <div className="tabular">
              Daily max trades reached: {dailyWarnings.tradesOpenedToday} /{" "}
              {dailyWarnings.maxTrades} trades opened today. You can still log this trade if it already happened.
            </div>
          )}
          {dailyWarnings.lossRReached && (
            <div className="tabular">
              Daily max loss R reached: -{dailyWarnings.lostRToday.toFixed(2)}R / -
              {dailyWarnings.maxLossR}R closed today. You can still log this trade if it already happened.
            </div>
          )}
        </div>
      )}

      {error && (
        <div className="p-3 rounded-[4px] border border-[var(--warn-border)] bg-[var(--warn-bg)] text-[var(--warn)] text-xs flex items-start gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {stepTab === "open" ? (
        <div className="space-y-3.5 text-xs">
          {/* Accounts Multi-Select */}
          <div className="border border-[var(--border)] bg-[var(--surface)] rounded-[6px] p-3.5 space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-medium text-[var(--text)]">
                Accounts (1 or more) *
              </span>
              <span className="text-[11px] text-[var(--muted)]">
                Copied ideas count as 1 trade in R &amp; win rate
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {accounts.map((acc) => {
                const selected = selectedAccountIds.includes(acc.id);
                return (
                  <button
                    key={acc.id}
                    type="button"
                    onClick={() => toggleAccount(acc.id)}
                    className={`px-2.5 py-1.5 rounded-[4px] border font-medium inline-flex items-center gap-1.5 ${
                      selected
                        ? "border-[var(--accent-border)] bg-[var(--accent-tint)] text-[var(--accent)]"
                        : "border-[var(--border)] bg-[var(--surface)] text-[var(--text-2)]"
                    }`}
                  >
                    {selected && <Check className="w-3 h-3" />}
                    <span>{acc.nickname}</span>
                    {acc.is_breached && (
                      <span className="text-[11px] text-[var(--warn)]">
                        (Breached)
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Asset, Direction, Opening Time */}
          <div className="border border-[var(--border)] bg-[var(--surface)] rounded-[6px] p-3.5 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block font-medium text-[var(--text-2)] mb-1">
                  Asset *
                </label>
                <input
                  type="text"
                  required
                  value={asset}
                  onChange={(e) => setAsset(e.target.value.toUpperCase())}
                  placeholder="XAUUSD"
                  className="w-full px-2.5 py-1.5 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] uppercase font-medium focus:outline-none focus:border-[var(--accent)]"
                />
                <div className="flex flex-wrap gap-1 mt-1.5">
                  {quickAssets.map((sym) => (
                    <button
                      key={sym}
                      type="button"
                      onClick={() => setAsset(sym)}
                      className={`px-1.5 py-0.5 rounded-[3px] border text-[11px] ${
                        asset === sym
                          ? "border-[var(--accent-border)] bg-[var(--accent-tint)] text-[var(--accent)]"
                          : "border-[var(--border)] bg-[var(--subtle)] text-[var(--muted)]"
                      }`}
                    >
                      {sym}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block font-medium text-[var(--text-2)] mb-1">
                  Direction *
                </label>
                <div className="grid grid-cols-2 rounded-[4px] border border-[var(--border)] bg-[var(--subtle)] p-0.5">
                  {(["buy", "sell"] as const).map((dir) => (
                    <button
                      key={dir}
                      type="button"
                      onClick={() => setDirection(dir)}
                      className={`py-1.5 rounded-[3px] font-medium uppercase ${
                        direction === dir
                          ? "bg-[var(--surface)] text-[var(--text)] border border-[var(--border)]"
                          : "text-[var(--muted)]"
                      }`}
                    >
                      {dir}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="font-medium text-[var(--text-2)]">
                    Opening Time (BST) *
                  </label>
                  <button
                    type="button"
                    onClick={() => setOpenedAtLocal(getServerNowDhakaInput())}
                    className="text-[11px] text-[var(--accent)] hover:underline"
                  >
                    Now
                  </button>
                </div>
                <input
                  type="datetime-local"
                  required
                  value={openedAtLocal}
                  onChange={(e) => setOpenedAtLocal(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] tabular focus:outline-none focus:border-[var(--accent)]"
                />
              </div>
            </div>

            {/* Prices */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 tabular pt-1">
              <div>
                <label className="block font-medium text-[var(--text-2)] mb-1">
                  Entry Price *
                </label>
                <input
                  type="number"
                  step="any"
                  min="0.00000001"
                  required
                  value={entryPrice}
                  onChange={(e) => setEntryPrice(e.target.value)}
                  placeholder="0.00"
                  className="w-full px-2.5 py-1.5 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] font-medium focus:outline-none focus:border-[var(--accent)]"
                />
              </div>
              <div>
                <label className="block font-medium text-[var(--text-2)] mb-1">
                  Stop Loss (optional)
                </label>
                <input
                  type="number"
                  step="any"
                  min="0.00000001"
                  value={stopLoss}
                  onChange={(e) => setStopLoss(e.target.value)}
                  placeholder="Optional"
                  className="w-full px-2.5 py-1.5 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
                />
              </div>
              <div>
                <label className="block font-medium text-[var(--text-2)] mb-1">
                  Take Profit (optional)
                </label>
                <input
                  type="number"
                  step="any"
                  min="0.00000001"
                  value={takeProfit}
                  onChange={(e) => setTakeProfit(e.target.value)}
                  placeholder="Optional"
                  className="w-full px-2.5 py-1.5 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
                />
              </div>
            </div>
          </div>

          {/* Per-Account Lot Size & Risk Amount */}
          <div className="border border-[var(--border)] bg-[var(--surface)] rounded-[6px] overflow-hidden">
            <div className="px-3.5 py-2 bg-[var(--subtle)] border-b border-[var(--border-soft)] flex items-center justify-between">
              <span className="font-medium text-[var(--text)]">
                Lot Size &amp; Initial Risk per Account *
              </span>
              <span className="tabular font-semibold text-[var(--text)]">
                Total Risk: {formatCurrency(totalInitialRiskUsd, "USD")}
              </span>
            </div>
            {selectedAccountIds.length === 0 ? (
              <div className="p-3 text-[var(--muted)]">
                Select at least one account above.
              </div>
            ) : (
              <div className="divide-y divide-[var(--border-soft)]">
                {selectedAccountIds.map((accId) => {
                  const acc = accountMap.get(accId);
                  if (!acc) return null;
                  const alloc = allocations[accId] ?? {
                    lotSize: "",
                    riskAmount: "",
                    netPnlAmount: "",
                  };
                  const riskAmt = Number(alloc.riskAmount || 0);
                  const riskPct =
                    riskAmt > 0 ? (riskAmt / Number(acc.size)) * 100 : 0;
                  const exceedsLimit = riskPct > Number(acc.max_risk_per_trade);

                  return (
                    <div key={accId} className="p-3 space-y-2 tabular">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <span className="font-medium text-[var(--text)]">
                            {acc.nickname}
                          </span>
                          <span className="text-[var(--muted)] ml-2">
                            ({formatCurrency(acc.size, acc.currency)} · limit{" "}
                            {acc.max_risk_per_trade}%)
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="text-[var(--text-2)]">
                            Risk:{" "}
                            <strong className="text-[var(--text)]">
                              {riskPct.toFixed(2)}%
                            </strong>
                          </span>
                          {exceedsLimit && (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[3px] border border-[var(--warn-border)] bg-[var(--warn-bg)] text-[var(--warn)] font-medium">
                              <AlertTriangle className="w-3 h-3" />
                              <span>Exceeds {acc.max_risk_per_trade}% limit</span>
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block text-[11px] text-[var(--muted)] mb-1">
                            Lot Size *
                          </label>
                          <input
                            type="number"
                            step="any"
                            min="0.0001"
                            required
                            value={alloc.lotSize}
                            onChange={(e) =>
                              updateAllocation(accId, "lotSize", e.target.value)
                            }
                            placeholder="1.00"
                            className="w-full px-2.5 py-1.5 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-[var(--muted)] mb-1">
                            Risk Amount ({acc.currency}) *
                          </label>
                          <input
                            type="number"
                            step="any"
                            min="0.0001"
                            required
                            value={alloc.riskAmount}
                            onChange={(e) =>
                              updateAllocation(accId, "riskAmount", e.target.value)
                            }
                            placeholder="500"
                            className="w-full px-2.5 py-1.5 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Strategy Checklist & Defined Edge */}
          <div className="border border-[var(--border)] bg-[var(--surface)] rounded-[6px] p-3.5 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="font-medium text-[var(--text-2)]">
                    Strategy
                  </label>
                  <Link
                    href="/strategies"
                    className="text-[11px] text-[var(--accent)] hover:underline"
                  >
                    Manage strategies
                  </Link>
                </div>
                <select
                  value={selectedStrategyId}
                  onChange={(e) => handleStrategySelect(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
                >
                  <option value="">No Strategy (Rule Violation)</option>
                  {activeStrategies.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.current_version?.name} (v{s.current_version?.version_number})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-medium text-[var(--text-2)] mb-1">
                  Defined, repeatable, backtested edge?
                </label>
                <div className="grid grid-cols-2 rounded-[4px] border border-[var(--border)] bg-[var(--subtle)] p-0.5">
                  {([true, false] as const).map((val) => (
                    <button
                      key={String(val)}
                      type="button"
                      disabled={!selectedStrategy}
                      onClick={() => setHasDefinedEdge(val)}
                      className={`py-1.5 rounded-[3px] font-medium disabled:opacity-60 ${
                        (selectedStrategy ? hasDefinedEdge : false) === val
                          ? "bg-[var(--surface)] text-[var(--text)] border border-[var(--border)]"
                          : "text-[var(--muted)]"
                      }`}
                    >
                      {val ? "Yes" : "No"}
                    </button>
                  ))}
                </div>
                {!selectedStrategy && (
                  <div className="text-[11px] text-[var(--muted)] mt-1">
                    Forced to No when using No Strategy.
                  </div>
                )}
              </div>
            </div>

            {selectedStrategy && ruleChecks.length > 0 && (
              <div className="space-y-1.5 pt-2 border-t border-[var(--border-soft)]">
                <div className="flex items-center justify-between">
                  <span className="font-medium text-[var(--text-2)]">
                    Strategy Checklist
                  </span>
                  <span
                    className={`text-[11px] font-medium ${
                      isRuleViolation
                        ? "text-[var(--warn)]"
                        : "text-[var(--text-2)]"
                    }`}
                  >
                    {isRuleViolation ? "Rule Violation (still savable)" : "Rule Compliant"}
                  </span>
                </div>
                {ruleChecks.map((rule, idx) => (
                  <label
                    key={rule.rule_id}
                    className="flex items-center justify-between gap-2 p-2 rounded-[4px] border border-[var(--border-soft)] bg-[var(--subtle)] cursor-pointer"
                  >
                    <span className="flex items-center gap-2 text-[var(--text)]">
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
                      <span>{rule.text}</span>
                    </span>
                    <span className="text-[11px] text-[var(--muted)]">
                      {rule.required ? "Required" : "Optional"}
                    </span>
                  </label>
                ))}
              </div>
            )}

            {!selectedStrategy && (
              <div className="p-2 rounded-[4px] border border-[var(--warn-border)] bg-[var(--warn-bg)] text-[var(--warn)] flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>
                  Marked as Rule Violation because No Strategy is selected (can still be saved).
                </span>
              </div>
            )}
          </div>

          {/* Risk Management Followed & Emotion Tag */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="border border-[var(--border)] bg-[var(--surface)] rounded-[6px] p-3 flex items-center justify-between gap-2">
              <span className="font-medium text-[var(--text)]">
                Did you follow risk management?
              </span>
              <div className="inline-flex rounded-[4px] border border-[var(--border)] bg-[var(--subtle)] p-0.5">
                {([true, false] as const).map((val) => (
                  <button
                    key={String(val)}
                    type="button"
                    onClick={() => setRiskFollowed(val)}
                    className={`px-3 py-1 rounded-[3px] font-medium ${
                      riskFollowed === val
                        ? "bg-[var(--surface)] text-[var(--text)] border border-[var(--border)]"
                        : "text-[var(--muted)]"
                    }`}
                  >
                    {val ? "Yes" : "No"}
                  </button>
                ))}
              </div>
            </div>

            <div className="border border-[var(--border)] bg-[var(--surface)] rounded-[6px] p-3 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="font-medium text-[var(--text)]">
                  Emotion Tag (optional)
                </span>
              </div>
              <input
                type="text"
                value={emotionTag}
                onChange={(e) => setEmotionTag(e.target.value)}
                placeholder="Calm, Focused, FOMO..."
                className="w-full px-2.5 py-1 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
              />
              <div className="flex flex-wrap gap-1">
                {EMOTION_TAGS.map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => setEmotionTag(tag)}
                    className={`px-1.5 py-0.5 rounded-[3px] border text-[11px] ${
                      emotionTag === tag
                        ? "border-[var(--accent-border)] bg-[var(--accent-tint)] text-[var(--accent)]"
                        : "border-[var(--border)] bg-[var(--subtle)] text-[var(--muted)]"
                    }`}
                  >
                    {tag}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Open Charts */}
          <ChartAttachments
            phase="open"
            items={openCharts}
            onAdd={(item) => setOpenCharts((prev) => [...prev, item])}
            onRemove={(item) =>
              setOpenCharts((prev) =>
                prev.filter((x) => x.localId !== item.localId)
              )
            }
            onUpdateReason={(item, nextReason) =>
              setOpenCharts((prev) =>
                prev.map((x) =>
                  x.localId === item.localId ? { ...x, reason: nextReason } : x
                )
              )
            }
          />
        </div>
      ) : (
        <div className="space-y-3.5 text-xs">
          {/* Close Step Toggle */}
          <div className="border border-[var(--border)] bg-[var(--surface)] rounded-[6px] p-3.5 flex items-center justify-between gap-2">
            <div>
              <div className="font-medium text-[var(--text)]">
                Log Close Details Now
              </div>
              <div className="text-[11px] text-[var(--muted)]">
                Leave off to save as an Open trade and close it later (or add partial closes).
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                if (!includeCloseNow && closedAtLocal < openedAtLocal) {
                  setClosedAtLocal(getServerNowDhakaInput());
                }
                setIncludeCloseNow((v) => !v);
              }}
              className={`px-3 py-1.5 rounded-[4px] border font-medium ${
                includeCloseNow
                  ? "border-[var(--accent-border)] bg-[var(--accent-tint)] text-[var(--accent)]"
                  : "border-[var(--border)] bg-[var(--subtle)] text-[var(--text-2)]"
              }`}
            >
              {includeCloseNow ? "Closing Now" : "Save as Open Trade"}
            </button>
          </div>

          {includeCloseNow && (
            <>
              <div className="border border-[var(--border)] bg-[var(--surface)] rounded-[6px] p-3.5 grid grid-cols-1 sm:grid-cols-2 gap-3 tabular">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="font-medium text-[var(--text-2)]">
                      Closing Time (BST) *
                    </label>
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
                    className="w-full px-2.5 py-1.5 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
                  />
                </div>
                <div>
                  <label className="block font-medium text-[var(--text-2)] mb-1">
                    Exit Price *
                  </label>
                  <input
                    type="number"
                    step="any"
                    min="0.00000001"
                    required
                    value={exitPrice}
                    onChange={(e) => setExitPrice(e.target.value)}
                    placeholder="0.00"
                    className="w-full px-2.5 py-1.5 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] font-medium"
                  />
                </div>
              </div>

              <div className="border border-[var(--border)] bg-[var(--surface)] rounded-[6px] overflow-hidden tabular">
                <div className="px-3.5 py-2 bg-[var(--subtle)] border-b border-[var(--border-soft)] flex items-center justify-between">
                  <span className="font-medium text-[var(--text)]">
                    Net P&amp;L After Commission &amp; Swap *
                  </span>
                  <span className={`font-semibold ${rTextClass(previewR)}`}>
                    {previewR !== null
                      ? `${formatSignedR(previewR)} (${previewResult})`
                      : "Enter P&L"}
                  </span>
                </div>
                <div className="divide-y divide-[var(--border-soft)]">
                  {selectedAccountIds.map((accId) => {
                    const acc = accountMap.get(accId);
                    if (!acc) return null;
                    return (
                      <div
                        key={accId}
                        className="px-3.5 py-2.5 flex items-center justify-between gap-3"
                      >
                        <span className="text-[var(--text)] font-medium">
                          {acc.nickname} ({acc.currency})
                        </span>
                        <input
                          type="number"
                          step="any"
                          required
                          value={allocations[accId]?.netPnlAmount ?? ""}
                          onChange={(e) =>
                            updateAllocation(accId, "netPnlAmount", e.target.value)
                          }
                          placeholder="-250.00 or 750.00"
                          className="w-44 px-2.5 py-1.5 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] text-right"
                        />
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="border border-[var(--border)] bg-[var(--surface)] rounded-[6px] p-3.5 space-y-2.5">
                <div>
                  <label className="block font-medium text-[var(--text-2)] mb-1">
                    Mistake Tags (optional)
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {MISTAKE_TAGS.map((tag) => {
                      const active = mistakeTags.includes(tag);
                      return (
                        <button
                          key={tag}
                          type="button"
                          onClick={() =>
                            setMistakeTags((prev) =>
                              active
                                ? prev.filter((t) => t !== tag)
                                : [...prev, tag]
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
                  <label className="block font-medium text-[var(--text-2)] mb-1">
                    Exit Notes (optional)
                  </label>
                  <textarea
                    rows={2}
                    value={exitNotes}
                    onChange={(e) => setExitNotes(e.target.value)}
                    placeholder="What happened at exit or management..."
                    className="w-full px-2.5 py-1.5 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
                  />
                </div>
              </div>

              <ChartAttachments
                phase="close"
                items={closeCharts}
                onAdd={(item) => setCloseCharts((prev) => [...prev, item])}
                onRemove={(item) =>
                  setCloseCharts((prev) =>
                    prev.filter((x) => x.localId !== item.localId)
                  )
                }
                onUpdateReason={(item, nextReason) =>
                  setCloseCharts((prev) =>
                    prev.map((x) =>
                      x.localId === item.localId ? { ...x, reason: nextReason } : x
                    )
                  )
                }
              />
            </>
          )}
        </div>
      )}

      {/* Inline Error Near Submit Action */}
      {error && (
        <div
          ref={submitErrorRef}
          className="p-3 rounded-[4px] border border-[var(--loss-border)] bg-[var(--loss-bg)] text-[var(--loss)] text-xs flex flex-wrap items-center justify-between gap-2"
        >
          <span className="flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </span>
          {(error.toLowerCase().includes("future") ||
            error.toLowerCase().includes("lock")) && (
            <button
              type="button"
              onClick={() => {
                const nowVal = getServerNowDhakaInput();
                setOpenedAtLocal(nowVal);
                setClosedAtLocal(nowVal);
                setError(null);
              }}
              className="px-2.5 py-1 rounded-[4px] border border-[var(--loss-border)] bg-[var(--surface)] text-[var(--text)] font-medium hover:bg-[var(--subtle)]"
            >
              Reset Times to Now
            </button>
          )}
        </div>
      )}

      {/* Submit Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--border)] text-xs">
        <span className="text-[var(--muted)]">
          Initial risk is locked permanently after the entry deadline.
        </span>
        <div className="flex items-center gap-2">
          {stepTab === "open" && (
            <button
              type="button"
              onClick={() => {
                setIncludeCloseNow(true);
                if (closedAtLocal < openedAtLocal) {
                  setClosedAtLocal(getServerNowDhakaInput());
                }
                setStepTab("close");
              }}
              className="px-3 py-2 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text-2)] font-medium"
            >
              Add Close Details →
            </button>
          )}
          <button
            type="submit"
            disabled={saving}
            className="px-4 py-2 rounded-[4px] bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] font-medium disabled:opacity-60"
          >
            {saving
              ? "Saving..."
              : includeCloseNow
              ? "Save Closed Trade"
              : "Save Open Trade"}
          </button>
        </div>
      </div>
    </form>
  );
}
