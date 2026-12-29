"use client";

import React, { useState } from "react";
import { AlertCircle } from "lucide-react";
import type { AccountPhase, AccountType, AccountWithEstimates } from "@/lib/types/database";

interface AccountFormProps {
  initial?: AccountWithEstimates | null;
  onSuccess: () => void;
  onCancel?: () => void;
}

export function AccountForm({ initial, onSuccess, onCancel }: AccountFormProps) {
  const isEditing = Boolean(initial);

  const [accountType, setAccountType] = useState<AccountType>(
    initial?.account_type ?? "prop_firm"
  );
  const [firmName, setFirmName] = useState(initial?.firm_or_broker_name ?? "");
  const [nickname, setNickname] = useState(initial?.nickname ?? "");
  const [size, setSize] = useState(initial ? String(initial.size) : "100000");
  const [currency, setCurrency] = useState(initial?.currency ?? "USD");
  const [usdRate, setUsdRate] = useState(
    initial ? String(initial.usd_conversion_rate) : "1"
  );
  const [phase, setPhase] = useState<AccountPhase>(
    initial?.phase ?? "challenge"
  );
  const [dailyLossLimit, setDailyLossLimit] = useState(
    initial?.daily_loss_limit !== null && initial?.daily_loss_limit !== undefined
      ? String(initial.daily_loss_limit)
      : "5"
  );
  const [maxDrawdown, setMaxDrawdown] = useState(
    initial?.max_drawdown !== null && initial?.max_drawdown !== undefined
      ? String(initial.max_drawdown)
      : "10"
  );
  const [profitTarget, setProfitTarget] = useState(
    initial?.profit_target !== null && initial?.profit_target !== undefined
      ? String(initial.profit_target)
      : "8"
  );
  const [maxRiskPerTrade, setMaxRiskPerTrade] = useState(
    initial ? String(initial.max_risk_per_trade) : "1"
  );

  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const handleCurrencyChange = (val: string) => {
    const upper = val.toUpperCase();
    setCurrency(upper);
    if (upper === "USD") {
      setUsdRate("1");
    }
  };

  const parseOptionalNum = (val: string): number | null => {
    const trimmed = val.trim();
    if (!trimmed) return null;
    const n = Number(trimmed);
    return Number.isFinite(n) ? n : null;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSaving(true);

    const payload = {
      account_type: accountType,
      firm_or_broker_name: firmName.trim(),
      nickname: nickname.trim(),
      size: Number(size),
      currency: currency.trim().toUpperCase(),
      usd_conversion_rate: currency.trim().toUpperCase() === "USD" ? 1 : Number(usdRate),
      phase: accountType === "prop_firm" ? phase : null,
      daily_loss_limit: parseOptionalNum(dailyLossLimit),
      max_drawdown: parseOptionalNum(maxDrawdown),
      profit_target: parseOptionalNum(profitTarget),
      max_risk_per_trade: Number(maxRiskPerTrade),
    };

    try {
      const endpoint = isEditing ? `/api/accounts/${initial!.id}` : "/api/accounts";
      const method = isEditing ? "PATCH" : "POST";
      const res = await fetch(endpoint, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || "Failed to save account");
        setSaving(false);
        return;
      }
      onSuccess();
    } catch {
      setError("Network error while saving account.");
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-3 text-xs">
      {error && (
        <div className="p-2.5 rounded-[4px] border border-[var(--warn-border)] bg-[var(--warn-bg)] text-[var(--warn)] flex items-start gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {/* Account Type */}
      <div>
        <label className="block font-medium text-[var(--text-2)] mb-1">
          Account Type
        </label>
        <div className="grid grid-cols-2 gap-1 p-0.5 rounded-[4px] border border-[var(--border)] bg-[var(--subtle)]">
          {(
            [
              ["prop_firm", "Prop Firm"],
              ["personal_broker", "Personal Broker"],
            ] as const
          ).map(([val, label]) => (
            <button
              key={val}
              type="button"
              onClick={() => setAccountType(val)}
              className={`py-1.5 rounded-[3px] font-medium ${
                accountType === val
                  ? "bg-[var(--surface)] text-[var(--text)] border border-[var(--border)]"
                  : "text-[var(--muted)]"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="block font-medium text-[var(--text-2)] mb-1">
            {accountType === "prop_firm" ? "Prop Firm Name" : "Broker Name"} *
          </label>
          <input
            type="text"
            required
            value={firmName}
            onChange={(e) => setFirmName(e.target.value)}
            placeholder={accountType === "prop_firm" ? "e.g. FTMO" : "e.g. IC Markets"}
            className="w-full px-2.5 py-2 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
          />
        </div>

        <div>
          <label className="block font-medium text-[var(--text-2)] mb-1">
            Account Nickname *
          </label>
          <input
            type="text"
            required
            value={nickname}
            onChange={(e) => setNickname(e.target.value)}
            placeholder="e.g. FTMO 100k #1"
            className="w-full px-2.5 py-2 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div>
          <label className="block font-medium text-[var(--text-2)] mb-1">
            Account Size *
          </label>
          <input
            type="number"
            step="0.01"
            min="1"
            required
            value={size}
            onChange={(e) => setSize(e.target.value)}
            className="w-full px-2.5 py-2 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] tabular focus:outline-none focus:border-[var(--accent)]"
          />
        </div>

        <div>
          <label className="block font-medium text-[var(--text-2)] mb-1">
            Currency *
          </label>
          <input
            type="text"
            required
            maxLength={10}
            value={currency}
            onChange={(e) => handleCurrencyChange(e.target.value)}
            placeholder="USD"
            className="w-full px-2.5 py-2 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] uppercase focus:outline-none focus:border-[var(--accent)]"
          />
        </div>

        <div>
          <label className="block font-medium text-[var(--text-2)] mb-1">
            USD Rate (1 {currency || "CCY"} = ? USD)
          </label>
          <input
            type="number"
            step="0.000001"
            min="0.000001"
            required
            disabled={currency.trim().toUpperCase() === "USD"}
            value={currency.trim().toUpperCase() === "USD" ? "1" : usdRate}
            onChange={(e) => setUsdRate(e.target.value)}
            className="w-full px-2.5 py-2 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] tabular disabled:opacity-60 focus:outline-none focus:border-[var(--accent)]"
          />
        </div>
      </div>

      {accountType === "prop_firm" && (
        <div>
          <label className="block font-medium text-[var(--text-2)] mb-1">
            Phase *
          </label>
          <div className="grid grid-cols-3 gap-1 p-0.5 rounded-[4px] border border-[var(--border)] bg-[var(--subtle)]">
            {(["challenge", "verification", "funded"] as const).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setPhase(p)}
                className={`py-1.5 rounded-[3px] font-medium capitalize ${
                  phase === p
                    ? "bg-[var(--surface)] text-[var(--text)] border border-[var(--border)]"
                    : "text-[var(--muted)]"
                }`}
              >
                {p}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div>
          <label className="block font-medium text-[var(--text-2)] mb-1">
            Daily Loss Limit (%) {accountType === "prop_firm" ? "*" : ""}
          </label>
          <input
            type="number"
            step="0.1"
            min="0"
            max="100"
            required={accountType === "prop_firm"}
            value={dailyLossLimit}
            onChange={(e) => setDailyLossLimit(e.target.value)}
            placeholder={accountType === "prop_firm" ? "5" : "Optional"}
            className="w-full px-2.5 py-2 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] tabular focus:outline-none focus:border-[var(--accent)]"
          />
        </div>

        <div>
          <label className="block font-medium text-[var(--text-2)] mb-1">
            Max Drawdown (%) {accountType === "prop_firm" ? "*" : ""}
          </label>
          <input
            type="number"
            step="0.1"
            min="0"
            max="100"
            required={accountType === "prop_firm"}
            value={maxDrawdown}
            onChange={(e) => setMaxDrawdown(e.target.value)}
            placeholder={accountType === "prop_firm" ? "10" : "Optional"}
            className="w-full px-2.5 py-2 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] tabular focus:outline-none focus:border-[var(--accent)]"
          />
        </div>

        <div>
          <label className="block font-medium text-[var(--text-2)] mb-1">
            Profit Target (%)
          </label>
          <input
            type="number"
            step="0.1"
            min="0"
            max="1000"
            value={profitTarget}
            onChange={(e) => setProfitTarget(e.target.value)}
            placeholder="Optional"
            className="w-full px-2.5 py-2 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] tabular focus:outline-none focus:border-[var(--accent)]"
          />
        </div>

        <div>
          <label className="block font-medium text-[var(--text-2)] mb-1">
            Max Risk / Trade (%) *
          </label>
          <input
            type="number"
            step="0.05"
            min="0.05"
            max="100"
            required
            value={maxRiskPerTrade}
            onChange={(e) => setMaxRiskPerTrade(e.target.value)}
            className="w-full px-2.5 py-2 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] tabular focus:outline-none focus:border-[var(--accent)]"
          />
        </div>
      </div>

      <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--border-soft)]">
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="px-3 py-1.5 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text-2)] font-medium"
          >
            Cancel
          </button>
        )}
        <button
          type="submit"
          disabled={saving}
          className="px-3 py-1.5 rounded-[4px] bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] font-medium disabled:opacity-60"
        >
          {saving ? "Saving..." : isEditing ? "Save Changes" : "Create Account"}
        </button>
      </div>
    </form>
  );
}
