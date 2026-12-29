"use client";

import React, { useMemo, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Save,
  Trash2,
} from "lucide-react";
import { getWeekDates } from "@/lib/calendar/aggregator";
import { formatCurrency } from "@/lib/format";
import { addDaysToDateStr, toDhakaDateString } from "@/lib/time/dhaka";
import {
  buildWeeklyReviewSummary,
  calculatePositionSize,
} from "@/lib/tools/calculations";
import { formatSignedR, rTextClass } from "@/lib/trades/calculations";
import type {
  AccountWithEstimates,
  DailyFeedback,
  DisciplineFlag,
  Profile,
  TradeWithDetails,
} from "@/lib/types/database";

interface AssetConfigRow {
  id?: string;
  symbol: string;
  contract_size: number;
  pip_or_tick_size: number | null;
}

const DEFAULT_CONTRACT_SIZES: Record<string, number> = {
  XAUUSD: 100,
  EURUSD: 100000,
  GBPUSD: 100000,
  USDJPY: 1000,
  NAS100: 1,
  US30: 1,
};

export function ToolsClient({
  profile,
  accounts,
  initialAssetConfigs,
  trades,
  feedbackList,
  flags,
}: {
  profile: Profile;
  accounts: AccountWithEstimates[];
  initialAssetConfigs: AssetConfigRow[];
  trades: TradeWithDetails[];
  feedbackList: DailyFeedback[];
  flags: DisciplineFlag[];
}) {
  // 1. Position Size Calculator State
  const [assetConfigs, setAssetConfigs] =
    useState<AssetConfigRow[]>(initialAssetConfigs);
  const [calcAccountId, setCalcAccountId] = useState<string>(
    accounts.find((a) => !a.is_breached)?.id ?? accounts[0]?.id ?? "custom"
  );
  const [customSize, setCustomSize] = useState("100000");
  const [customCurrency, setCustomCurrency] = useState("USD");
  const [customRate, setCustomRate] = useState("1");

  const [symbol, setSymbol] = useState("XAUUSD");
  const [riskPct, setRiskPct] = useState("1");
  const [stopDistance, setStopDistance] = useState("10");

  const configMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const [k, v] of Object.entries(DEFAULT_CONTRACT_SIZES)) {
      map.set(k, v);
    }
    for (const row of assetConfigs) {
      map.set(row.symbol.toUpperCase(), Number(row.contract_size));
    }
    return map;
  }, [assetConfigs]);

  const [contractSize, setContractSize] = useState<string>(() =>
    String(configMap.get("XAUUSD") ?? 100)
  );
  const [configMsg, setConfigMsg] = useState<string | null>(null);

  const handleSymbolChange = (nextSym: string) => {
    const upper = nextSym.toUpperCase();
    setSymbol(upper);
    const known = configMap.get(upper);
    if (known) setContractSize(String(known));
  };

  const selectedAccount = accounts.find((a) => a.id === calcAccountId) ?? null;
  const activeSize = selectedAccount
    ? Number(selectedAccount.size)
    : Number(customSize || 0);
  const activeCurrency = selectedAccount
    ? selectedAccount.currency
    : customCurrency;
  const activeRate = selectedAccount
    ? Number(selectedAccount.usd_conversion_rate)
    : Number(customRate || 1);

  const posResult = calculatePositionSize({
    accountSize: activeSize,
    usdConversionRate: activeRate,
    riskPercent: Number(riskPct || 0),
    stopDistance: Number(stopDistance || 0),
    contractSize: Number(contractSize || 0),
  });

  const saveContractConfig = async () => {
    setConfigMsg(null);
    const upper = symbol.trim().toUpperCase();
    const cs = Number(contractSize);
    if (!upper || !cs || cs <= 0) return;

    const res = await fetch("/api/tools/assets", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ symbol: upper, contract_size: cs }),
    });
    if (res.ok) {
      const json = await res.json();
      setAssetConfigs((prev) => [
        ...prev.filter((x) => x.symbol !== upper),
        json.config,
      ]);
      setConfigMsg(`Saved ${upper} contract size = ${cs}.`);
    }
  };

  const deleteContractConfig = async (sym: string) => {
    await fetch(`/api/tools/assets?symbol=${encodeURIComponent(sym)}`, {
      method: "DELETE",
    });
    setAssetConfigs((prev) => prev.filter((x) => x.symbol !== sym));
  };

  // 2. Daily Limits State
  const [maxTrades, setMaxTrades] = useState(
    profile.daily_max_trades ? String(profile.daily_max_trades) : ""
  );
  const [maxLossR, setMaxLossR] = useState(
    profile.daily_max_loss_r ? String(profile.daily_max_loss_r) : ""
  );
  const [limitsStatus, setLimitsStatus] = useState<string | null>(null);
  const [limitsErr, setLimitsErr] = useState<string | null>(null);

  const saveDailyLimits = async (e: React.FormEvent) => {
    e.preventDefault();
    setLimitsErr(null);
    setLimitsStatus(null);
    const res = await fetch("/api/tools/limits", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        daily_max_trades: maxTrades.trim() ? Number(maxTrades) : null,
        daily_max_loss_r: maxLossR.trim() ? Number(maxLossR) : null,
      }),
    });
    const json = await res.json();
    if (!res.ok) {
      setLimitsErr(json.error || "Failed to save limits");
      return;
    }
    setLimitsStatus("Daily warning limits updated.");
  };

  // 3. Weekly Review State
  const [weekAnchor, setWeekAnchor] = useState<string>(() =>
    toDhakaDateString(new Date())
  );
  const weekDates = useMemo(() => getWeekDates(weekAnchor), [weekAnchor]);
  const weeklyReview = useMemo(
    () => buildWeeklyReviewSummary(weekDates, trades, feedbackList, flags),
    [weekDates, trades, feedbackList, flags]
  );

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-base font-semibold text-[var(--text)]">
          Trader Tools
        </h1>
        <p className="text-xs text-[var(--muted)]">
          Position size calculator with editable contract sizes, optional daily warning limits, and weekly behaviour review.
        </p>
      </div>

      {/* Section 13a: Position Size Calculator */}
      <div className="border border-[var(--border)] bg-[var(--surface)] rounded-[6px] p-4 space-y-3 text-xs tabular">
        <div className="font-semibold text-[var(--text)] border-b border-[var(--border-soft)] pb-2">
          Position Size Calculator
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-[var(--muted)] mb-1">Account</label>
            <select
              value={calcAccountId}
              onChange={(e) => setCalcAccountId(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
            >
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.nickname} ({formatCurrency(a.size, a.currency)})
                </option>
              ))}
              <option value="custom">Custom Size</option>
            </select>
          </div>

          <div>
            <label className="block text-[var(--muted)] mb-1">
              Asset Symbol
            </label>
            <input
              type="text"
              value={symbol}
              onChange={(e) => handleSymbolChange(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] uppercase font-medium"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-[var(--muted)]">
                Contract Size (per 1.0 lot)
              </label>
              <button
                type="button"
                onClick={saveContractConfig}
                className="text-[var(--accent)] hover:underline inline-flex items-center gap-1"
              >
                <Save className="w-3 h-3" />
                <span>Save</span>
              </button>
            </div>
            <input
              type="number"
              step="any"
              min="0.0001"
              value={contractSize}
              onChange={(e) => setContractSize(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-[4px] border border-[var(--border)] bg-[var(--surface)]"
            />
          </div>
        </div>

        {calcAccountId === "custom" && (
          <div className="grid grid-cols-3 gap-3">
            <input
              type="number"
              value={customSize}
              onChange={(e) => setCustomSize(e.target.value)}
              placeholder="Account Size"
              className="px-2.5 py-1.5 rounded-[4px] border border-[var(--border)] bg-[var(--surface)]"
            />
            <input
              type="text"
              value={customCurrency}
              onChange={(e) => setCustomCurrency(e.target.value.toUpperCase())}
              placeholder="Currency"
              className="px-2.5 py-1.5 rounded-[4px] border border-[var(--border)] bg-[var(--surface)]"
            />
            <input
              type="number"
              step="0.0001"
              value={customRate}
              onChange={(e) => setCustomRate(e.target.value)}
              placeholder="USD Rate"
              className="px-2.5 py-1.5 rounded-[4px] border border-[var(--border)] bg-[var(--surface)]"
            />
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-[var(--muted)] mb-1">
              Risk Percent (%)
            </label>
            <input
              type="number"
              step="0.05"
              min="0.01"
              value={riskPct}
              onChange={(e) => setRiskPct(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-[4px] border border-[var(--border)] bg-[var(--surface)]"
            />
          </div>
          <div>
            <label className="block text-[var(--muted)] mb-1">
              Stop Distance (price units, e.g. 10.00 for Gold or 0.0020 for EURUSD)
            </label>
            <input
              type="number"
              step="any"
              min="0.000001"
              value={stopDistance}
              onChange={(e) => setStopDistance(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-[4px] border border-[var(--border)] bg-[var(--surface)]"
            />
          </div>
        </div>

        <div className="p-3 rounded-[4px] border border-[var(--border)] bg-[var(--subtle)] grid grid-cols-3 gap-3">
          <div>
            <div className="text-[var(--muted)]">Recommended Lot Size</div>
            <div className="text-base font-semibold text-[var(--accent)] mt-0.5">
              {posResult.lotSize} lots
            </div>
          </div>
          <div>
            <div className="text-[var(--muted)]">Risk ({activeCurrency})</div>
            <div className="text-sm font-semibold text-[var(--text)] mt-0.5">
              {formatCurrency(posResult.riskAmountAccount, activeCurrency)}
            </div>
          </div>
          <div>
            <div className="text-[var(--muted)]">Risk (USD)</div>
            <div className="text-sm font-semibold text-[var(--text)] mt-0.5">
              {formatCurrency(posResult.riskAmountUsd, "USD")}
            </div>
          </div>
        </div>

        {configMsg && (
          <div className="text-[var(--accent)]">{configMsg}</div>
        )}

        {assetConfigs.length > 0 && (
          <div className="flex flex-wrap gap-1.5 pt-1">
            {assetConfigs.map((cfg) => (
              <span
                key={cfg.symbol}
                className="inline-flex items-center gap-1.5 px-2 py-1 rounded-[4px] border border-[var(--border)] bg-[var(--surface)]"
              >
                <button
                  type="button"
                  onClick={() => handleSymbolChange(cfg.symbol)}
                  className="font-medium text-[var(--text)] hover:text-[var(--accent)]"
                >
                  {cfg.symbol}: {cfg.contract_size}
                </button>
                <button
                  type="button"
                  onClick={() => deleteContractConfig(cfg.symbol)}
                  className="text-[var(--muted)] hover:text-[var(--text)]"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Section 13b: Optional Daily Limits (Warning Only) */}
      <form
        onSubmit={saveDailyLimits}
        className="border border-[var(--border)] bg-[var(--surface)] rounded-[6px] p-4 space-y-3 text-xs tabular"
      >
        <div className="border-b border-[var(--border-soft)] pb-2">
          <div className="font-semibold text-[var(--text)]">
            Optional Daily Limits (Warnings Only)
          </div>
          <p className="text-[var(--muted)] mt-0.5">
            Shows a warning on Home and Add Trade when reached. Never blocks logging a trade that already happened.
          </p>
        </div>

        {limitsErr && (
          <div className="p-2 rounded-[4px] border border-[var(--warn-border)] bg-[var(--warn-bg)] text-[var(--warn)] flex items-center gap-1.5">
            <AlertCircle className="w-3.5 h-3.5" />
            <span>{limitsErr}</span>
          </div>
        )}
        {limitsStatus && (
          <div className="p-2 rounded-[4px] border border-[var(--accent-border)] bg-[var(--accent-tint)] text-[var(--text)] flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 text-[var(--accent)]" />
            <span>{limitsStatus}</span>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-[var(--muted)] mb-1">
              Max Trades Opened Per Day (optional)
            </label>
            <input
              type="number"
              min="1"
              value={maxTrades}
              onChange={(e) => setMaxTrades(e.target.value)}
              placeholder="e.g. 3"
              className="w-full px-2.5 py-1.5 rounded-[4px] border border-[var(--border)] bg-[var(--surface)]"
            />
          </div>
          <div>
            <label className="block text-[var(--muted)] mb-1">
              Max Lost R Per Day (optional)
            </label>
            <input
              type="number"
              step="0.25"
              min="0.25"
              value={maxLossR}
              onChange={(e) => setMaxLossR(e.target.value)}
              placeholder="e.g. 2.0"
              className="w-full px-2.5 py-1.5 rounded-[4px] border border-[var(--border)] bg-[var(--surface)]"
            />
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            className="px-3.5 py-1.5 rounded-[4px] bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] font-medium"
          >
            Save Daily Limits
          </button>
        </div>
      </form>

      {/* Section 13c: Weekly Behaviour Review */}
      <div className="border border-[var(--border)] bg-[var(--surface)] rounded-[6px] p-4 space-y-3 text-xs tabular">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-soft)] pb-2">
          <div>
            <div className="font-semibold text-[var(--text)]">
              Weekly Review (Best &amp; Worst Behaviour)
            </div>
            <div className="text-[var(--muted)]">
              Monday {weeklyReview.weekStart} → Sunday {weeklyReview.weekEnd} (Asia/Dhaka)
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setWeekAnchor(addDaysToDateStr(weekAnchor, -7))}
              className="p-1.5 rounded-[4px] border border-[var(--border)]"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setWeekAnchor(toDhakaDateString(new Date()))}
              className="px-2.5 py-1 rounded-[4px] border border-[var(--border)] bg-[var(--subtle)]"
            >
              This Week
            </button>
            <button
              type="button"
              onClick={() => setWeekAnchor(addDaysToDateStr(weekAnchor, 7))}
              className="p-1.5 rounded-[4px] border border-[var(--border)]"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="p-2.5 rounded-[4px] bg-[var(--subtle)]">
            <div className="text-[var(--muted)]">Weekly Net R</div>
            <div className={`text-sm font-semibold mt-0.5 ${rTextClass(weeklyReview.netR)}`}>
              {weeklyReview.totalClosedTrades > 0
                ? formatSignedR(weeklyReview.netR)
                : "0.00R"}
            </div>
          </div>
          <div className="p-2.5 rounded-[4px] bg-[var(--subtle)]">
            <div className="text-[var(--muted)]">Rule Compliance</div>
            <div className="text-sm font-semibold text-[var(--text)] mt-0.5">
              {weeklyReview.ruleCompliantCount} OK · {weeklyReview.ruleViolationCount} Viol
            </div>
          </div>
          <div className="p-2.5 rounded-[4px] bg-[var(--subtle)]">
            <div className="text-[var(--muted)]">Risk Followed</div>
            <div className="text-sm font-semibold text-[var(--text)] mt-0.5">
              {weeklyReview.riskFollowedCount} Yes · {weeklyReview.riskNotFollowedCount} No
            </div>
          </div>
          <div className="p-2.5 rounded-[4px] bg-[var(--subtle)]">
            <div className="text-[var(--muted)]">Daily Feedback / Flags</div>
            <div className="text-sm font-semibold text-[var(--text)] mt-0.5">
              {weeklyReview.feedbackSubmittedCount} logged · {weeklyReview.disciplineFlagsCount} flags
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="p-3 rounded-[4px] border border-[var(--border-soft)] space-y-1.5">
            <div className="font-semibold text-[var(--text)]">Best Behaviour &amp; Edges</div>
            {weeklyReview.bestSession && (
              <div className="text-[var(--text-2)]">
                Best Session: {weeklyReview.bestSession.label} (
                {formatSignedR(weeklyReview.bestSession.netR)})
              </div>
            )}
            {weeklyReview.bestAsset && (
              <div className="text-[var(--text-2)]">
                Best Asset: {weeklyReview.bestAsset.asset} (
                {formatSignedR(weeklyReview.bestAsset.netR)})
              </div>
            )}
            {weeklyReview.highlights.length === 0 ? (
              <div className="text-[var(--muted)]">No highlights recorded this week.</div>
            ) : (
              weeklyReview.highlights.map((h, i) => (
                <div key={i} className="text-[var(--pos)]">
                  + {h}
                </div>
              ))
            )}
          </div>

          <div className="p-3 rounded-[4px] border border-[var(--border-soft)] space-y-1.5">
            <div className="font-semibold text-[var(--text)]">Worst Behaviour &amp; Leaks</div>
            {weeklyReview.worstSession && (
              <div className="text-[var(--text-2)]">
                Weakest Session: {weeklyReview.worstSession.label} (
                {formatSignedR(weeklyReview.worstSession.netR)})
              </div>
            )}
            {weeklyReview.worstAsset && (
              <div className="text-[var(--text-2)]">
                Weakest Asset: {weeklyReview.worstAsset.asset} (
                {formatSignedR(weeklyReview.worstAsset.netR)})
              </div>
            )}
            {weeklyReview.improvements.length === 0 ? (
              <div className="text-[var(--muted)]">No discipline or risk leaks detected.</div>
            ) : (
              weeklyReview.improvements.map((imp, i) => (
                <div key={i} className="text-[var(--warn)]">
                  ! {imp}
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
