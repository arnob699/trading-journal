"use client";

import React, { useState } from "react";
import {
  AlertCircle,
  Archive,
  ArchiveRestore,
  ChevronDown,
  ChevronUp,
  Edit3,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import type { StrategyRule, StrategyWithVersions } from "@/lib/types/database";
import { countWords } from "@/lib/validation/trades";

function emptyRule(): StrategyRule {
  return {
    id: crypto.randomUUID(),
    text: "",
    required: true,
  };
}

export function StrategiesManager({
  initialStrategies,
}: {
  initialStrategies: StrategyWithVersions[];
}) {
  const [strategies, setStrategies] =
    useState<StrategyWithVersions[]>(initialStrategies);
  const [showArchived, setShowArchived] = useState(false);
  const [editingStrategy, setEditingStrategy] =
    useState<StrategyWithVersions | null>(null);
  const [creating, setCreating] = useState(false);
  const [expandedHistory, setExpandedHistory] = useState<string | null>(null);

  // Form state
  const [name, setName] = useState("");
  const [bullets, setBullets] = useState<string[]>([""]);
  const [rules, setRules] = useState<StrategyRule[]>([emptyRule()]);
  const [hasBacktestedEdge, setHasBacktestedEdge] = useState(true);
  const [sampleSize, setSampleSize] = useState("");
  const [winRate, setWinRate] = useState("");
  const [avgR, setAvgR] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const reloadStrategies = async () => {
    const res = await fetch("/api/strategies");
    if (res.ok) {
      const json = await res.json();
      setStrategies(json.strategies);
    }
  };

  const resetForm = () => {
    setName("");
    setBullets([""]);
    setRules([emptyRule()]);
    setHasBacktestedEdge(true);
    setSampleSize("");
    setWinRate("");
    setAvgR("");
    setError(null);
  };

  const openCreate = () => {
    setEditingStrategy(null);
    resetForm();
    setCreating(true);
  };

  const openEdit = (strat: StrategyWithVersions) => {
    const v = strat.current_version;
    if (!v) return;
    setCreating(false);
    setEditingStrategy(strat);
    setName(v.name);
    setBullets(v.description_bullets.length ? v.description_bullets : [""]);
    setRules(v.rules.length ? v.rules : [emptyRule()]);
    setHasBacktestedEdge(v.has_backtested_edge);
    setSampleSize(
      v.backtest_sample_size !== null ? String(v.backtest_sample_size) : ""
    );
    setWinRate(
      v.backtest_win_rate !== null ? String(v.backtest_win_rate) : ""
    );
    setAvgR(v.backtest_avg_r !== null ? String(v.backtest_avg_r) : "");
    setError(null);
  };

  const closeForm = () => {
    setCreating(false);
    setEditingStrategy(null);
    resetForm();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const words = countWords(name);
    if (words < 2 || words > 3) {
      setError("Strategy name must be 2 to 3 words.");
      return;
    }

    const cleanBullets = bullets.map((b) => b.trim()).filter(Boolean);
    if (cleanBullets.length === 0) {
      setError("Add at least one description bullet point.");
      return;
    }

    const cleanRules = rules
      .map((r) => ({ ...r, text: r.text.trim() }))
      .filter((r) => r.text.length > 0);

    setSaving(true);
    try {
      const payload = {
        name: name.trim(),
        description_bullets: cleanBullets,
        rules: cleanRules,
        has_backtested_edge: hasBacktestedEdge,
        backtest_sample_size: sampleSize.trim() ? Number(sampleSize) : null,
        backtest_win_rate: winRate.trim() ? Number(winRate) : null,
        backtest_avg_r: avgR.trim() ? Number(avgR) : null,
      };

      const res = editingStrategy
        ? await fetch(`/api/strategies/${editingStrategy.id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          })
        : await fetch("/api/strategies", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          });

      const json = await res.json();
      if (!res.ok) {
        setError(json.error || "Failed to save strategy");
        setSaving(false);
        return;
      }

      await reloadStrategies();
      setSaving(false);
      closeForm();
    } catch {
      setError("Network error while saving strategy.");
      setSaving(false);
    }
  };

  const handleToggleArchive = async (strat: StrategyWithVersions) => {
    const res = await fetch(`/api/strategies/${strat.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ is_archived: !strat.is_archived }),
    });
    if (res.ok) {
      await reloadStrategies();
    }
  };

  const handleDelete = async (strat: StrategyWithVersions) => {
    setError(null);
    const res = await fetch(`/api/strategies/${strat.id}`, {
      method: "DELETE",
    });
    const json = await res.json();
    if (!res.ok) {
      setError(json.error || "Cannot delete strategy");
      return;
    }
    await reloadStrategies();
  };

  const visibleStrategies = strategies.filter((s) =>
    showArchived ? true : !s.is_archived
  );
  const wordCount = countWords(name);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-base font-semibold text-[var(--text)]">
            Strategy Library
          </h1>
          <p className="text-xs text-[var(--muted)]">
            Editing a strategy creates a new version so past trade rules and results never change.
          </p>
        </div>

        <div className="flex items-center gap-2 text-xs">
          <button
            type="button"
            onClick={() => setShowArchived((v) => !v)}
            className="px-2.5 py-1.5 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text-2)] font-medium"
          >
            {showArchived ? "Hide Archived" : "Show Archived"}
          </button>
          <button
            type="button"
            onClick={creating ? closeForm : openCreate}
            className="px-3 py-1.5 rounded-[4px] bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] font-medium inline-flex items-center gap-1"
          >
            {creating ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
            <span>{creating ? "Close" : "New Strategy"}</span>
          </button>
        </div>
      </div>

      {error && !creating && !editingStrategy && (
        <div className="p-2.5 rounded-[4px] border border-[var(--warn-border)] bg-[var(--warn-bg)] text-[var(--warn)] text-xs flex items-start gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {(creating || editingStrategy) && (
        <form
          onSubmit={handleSubmit}
          className="border border-[var(--border)] bg-[var(--surface)] rounded-[6px] p-4 space-y-3.5 text-xs"
        >
          <div className="flex items-center justify-between border-b border-[var(--border-soft)] pb-2">
            <div>
              <h2 className="font-semibold text-[var(--text)]">
                {editingStrategy
                  ? `Create New Version (v${
                      (editingStrategy.current_version?.version_number ?? 1) + 1
                    }) — ${editingStrategy.current_version?.name}`
                  : "Create Strategy"}
              </h2>
              {editingStrategy && (
                <p className="text-[11px] text-[var(--muted)] mt-0.5">
                  Past trades remain linked to v
                  {editingStrategy.current_version?.version_number}.
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={closeForm}
              className="text-[var(--muted)] hover:text-[var(--text)]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {error && (
            <div className="p-2.5 rounded-[4px] border border-[var(--warn-border)] bg-[var(--warn-bg)] text-[var(--warn)] flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {/* Strategy Name (2-3 words) */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="font-medium text-[var(--text-2)]">
                Strategy Name (2 to 3 words) *
              </label>
              <span
                className={`tabular ${
                  wordCount >= 2 && wordCount <= 3
                    ? "text-[var(--text-2)]"
                    : "text-[var(--warn)]"
                }`}
              >
                {wordCount} word{wordCount === 1 ? "" : "s"}
              </span>
            </div>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. London Break Retest"
              className="w-full px-3 py-2 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
            />
          </div>

          {/* Description Bullets */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="font-medium text-[var(--text-2)]">
                Description Bullet Points *
              </label>
              <button
                type="button"
                onClick={() => setBullets((prev) => [...prev, ""])}
                className="text-[var(--accent)] font-medium hover:underline"
              >
                + Add bullet
              </button>
            </div>
            {bullets.map((bullet, idx) => (
              <div key={idx} className="flex items-center gap-2">
                <span className="text-[var(--muted)]">•</span>
                <input
                  type="text"
                  value={bullet}
                  onChange={(e) => {
                    const next = [...bullets];
                    next[idx] = e.target.value;
                    setBullets(next);
                  }}
                  placeholder="Entry context, invalidation, or management rule"
                  className="flex-1 px-2.5 py-1.5 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
                />
                {bullets.length > 1 && (
                  <button
                    type="button"
                    onClick={() =>
                      setBullets((prev) => prev.filter((_, i) => i !== idx))
                    }
                    className="p-1 text-[var(--muted)] hover:text-[var(--text)]"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>

          {/* Rules Checklist */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="font-medium text-[var(--text-2)]">
                Checklist Rules (Required or Optional)
              </label>
              <button
                type="button"
                onClick={() => setRules((prev) => [...prev, emptyRule()])}
                className="text-[var(--accent)] font-medium hover:underline"
              >
                + Add rule
              </button>
            </div>
            {rules.map((rule, idx) => (
              <div key={rule.id} className="flex items-center gap-2">
                <input
                  type="text"
                  value={rule.text}
                  onChange={(e) => {
                    const next = [...rules];
                    next[idx] = { ...rule, text: e.target.value };
                    setRules(next);
                  }}
                  placeholder="e.g. HTF liquidity sweep confirmed"
                  className="flex-1 px-2.5 py-1.5 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
                />
                <button
                  type="button"
                  onClick={() => {
                    const next = [...rules];
                    next[idx] = { ...rule, required: !rule.required };
                    setRules(next);
                  }}
                  className={`px-2 py-1.5 rounded-[4px] border font-medium shrink-0 ${
                    rule.required
                      ? "border-[var(--accent-border)] bg-[var(--accent-tint)] text-[var(--accent)]"
                      : "border-[var(--border)] bg-[var(--subtle)] text-[var(--muted)]"
                  }`}
                >
                  {rule.required ? "Required" : "Optional"}
                </button>
                {rules.length > 1 && (
                  <button
                    type="button"
                    onClick={() =>
                      setRules((prev) => prev.filter((_, i) => i !== idx))
                    }
                    className="p-1 text-[var(--muted)] hover:text-[var(--text)]"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>

          {/* Backtested Edge */}
          <div className="p-3 rounded-[4px] border border-[var(--border-soft)] bg-[var(--subtle)] space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="font-medium text-[var(--text)]">
                  Backtested Edge?
                </div>
                <div className="text-[11px] text-[var(--muted)]">
                  A defined edge means a repeatable strategy that has been backtested.
                </div>
              </div>
              <div className="inline-flex rounded-[4px] border border-[var(--border)] bg-[var(--surface)] p-0.5">
                {([true, false] as const).map((val) => (
                  <button
                    key={String(val)}
                    type="button"
                    onClick={() => setHasBacktestedEdge(val)}
                    className={`px-3 py-1 rounded-[3px] font-medium ${
                      hasBacktestedEdge === val
                        ? "bg-[var(--accent)] text-[var(--accent-fg)]"
                        : "text-[var(--muted)]"
                    }`}
                  >
                    {val ? "Yes" : "No"}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 tabular">
              <div>
                <label className="block text-[var(--muted)] mb-1">
                  Sample Size (optional)
                </label>
                <input
                  type="number"
                  min="0"
                  value={sampleSize}
                  onChange={(e) => setSampleSize(e.target.value)}
                  placeholder="e.g. 120"
                  className="w-full px-2.5 py-1.5 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
                />
              </div>
              <div>
                <label className="block text-[var(--muted)] mb-1">
                  Backtest Win Rate % (optional)
                </label>
                <input
                  type="number"
                  step="0.1"
                  min="0"
                  max="100"
                  value={winRate}
                  onChange={(e) => setWinRate(e.target.value)}
                  placeholder="e.g. 58.5"
                  className="w-full px-2.5 py-1.5 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
                />
              </div>
              <div>
                <label className="block text-[var(--muted)] mb-1">
                  Backtest Avg R (optional)
                </label>
                <input
                  type="number"
                  step="0.01"
                  value={avgR}
                  onChange={(e) => setAvgR(e.target.value)}
                  placeholder="e.g. 1.65"
                  className="w-full px-2.5 py-1.5 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
                />
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border-soft)]">
            <button
              type="button"
              onClick={closeForm}
              className="px-3 py-1.5 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text-2)] font-medium"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-3 py-1.5 rounded-[4px] bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] font-medium disabled:opacity-60"
            >
              {saving
                ? "Saving..."
                : editingStrategy
                ? "Save New Version"
                : "Create Strategy"}
            </button>
          </div>
        </form>
      )}

      {/* Strategy List */}
      {visibleStrategies.length === 0 ? (
        <div className="border border-[var(--border)] bg-[var(--surface)] rounded-[6px] p-8 text-center space-y-2">
          <div className="text-sm font-medium text-[var(--text)]">
            No strategies in your library
          </div>
          <p className="text-xs text-[var(--muted)] max-w-md mx-auto">
            Define your repeatable strategies once with rule checklists and backtested stats so logging trades stays under a minute.
          </p>
          <button
            type="button"
            onClick={openCreate}
            className="mt-1 px-3 py-1.5 rounded-[4px] bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-medium inline-flex items-center gap-1"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Create First Strategy</span>
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {visibleStrategies.map((strat) => {
            const v = strat.current_version;
            if (!v) return null;
            const historyOpen = expandedHistory === strat.id;
            return (
              <div
                key={strat.id}
                className="border border-[var(--border)] bg-[var(--surface)] rounded-[6px] p-4 space-y-3 text-xs"
              >
                <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[var(--border-soft)] pb-2.5">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-sm font-semibold text-[var(--text)]">
                        {v.name}
                      </h3>
                      <span className="px-1.5 py-0.5 rounded-[3px] border border-[var(--border)] bg-[var(--subtle)] text-[var(--text-2)] tabular">
                        v{v.version_number}
                      </span>
                      <span className="px-1.5 py-0.5 rounded-[3px] border border-[var(--border)] bg-[var(--subtle)] text-[var(--text-2)]">
                        {v.has_backtested_edge ? "Edge: Yes" : "Edge: No"}
                      </span>
                      {strat.is_archived && (
                        <span className="px-1.5 py-0.5 rounded-[3px] border border-[var(--warn-border)] bg-[var(--warn-bg)] text-[var(--warn)]">
                          Archived
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-[var(--muted)] tabular mt-1">
                      Used in {strat.trade_count} trade{strat.trade_count === 1 ? "" : "s"}
                      {v.backtest_sample_size !== null &&
                        ` · Backtest n=${v.backtest_sample_size}`}
                      {v.backtest_win_rate !== null &&
                        ` · WR ${v.backtest_win_rate}%`}
                      {v.backtest_avg_r !== null &&
                        ` · Avg ${v.backtest_avg_r}R`}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => openEdit(strat)}
                      className="px-2.5 py-1 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] font-medium inline-flex items-center gap-1"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      <span>New Version</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleToggleArchive(strat)}
                      className="px-2.5 py-1 rounded-[4px] border border-[var(--border)] bg-[var(--subtle)] text-[var(--text-2)] inline-flex items-center gap-1"
                    >
                      {strat.is_archived ? (
                        <>
                          <ArchiveRestore className="w-3.5 h-3.5" />
                          <span>Unarchive</span>
                        </>
                      ) : (
                        <>
                          <Archive className="w-3.5 h-3.5" />
                          <span>Archive</span>
                        </>
                      )}
                    </button>
                    {strat.trade_count === 0 && (
                      <button
                        type="button"
                        onClick={() => handleDelete(strat)}
                        className="px-2 py-1 rounded-[4px] border border-[var(--border)] bg-[var(--subtle)] text-[var(--muted)] hover:text-[var(--text)] inline-flex items-center gap-1"
                        title="Delete unused strategy"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div>
                    <div className="font-medium text-[var(--text-2)] mb-1">
                      Description
                    </div>
                    <ul className="list-disc pl-4 space-y-0.5 text-[var(--text-2)]">
                      {v.description_bullets.map((b, i) => (
                        <li key={i}>{b}</li>
                      ))}
                    </ul>
                  </div>
                  <div>
                    <div className="font-medium text-[var(--text-2)] mb-1">
                      Checklist ({v.rules.length} rule
                      {v.rules.length === 1 ? "" : "s"})
                    </div>
                    {v.rules.length === 0 ? (
                      <div className="text-[var(--muted)]">No checklist rules defined.</div>
                    ) : (
                      <ul className="space-y-1">
                        {v.rules.map((r) => (
                          <li
                            key={r.id}
                            className="flex items-center justify-between gap-2 text-[var(--text-2)]"
                          >
                            <span>• {r.text}</span>
                            <span className="text-[11px] text-[var(--muted)] shrink-0">
                              {r.required ? "Required" : "Optional"}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>

                {strat.versions.length > 1 && (
                  <div className="pt-2 border-t border-[var(--border-soft)]">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedHistory(historyOpen ? null : strat.id)
                      }
                      className="text-[11px] text-[var(--muted)] hover:text-[var(--text)] inline-flex items-center gap-1"
                    >
                      {historyOpen ? (
                        <ChevronUp className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" />
                      )}
                      <span>
                        Version History ({strat.versions.length} versions)
                      </span>
                    </button>
                    {historyOpen && (
                      <div className="mt-2 space-y-1.5 pl-2 border-l border-[var(--border)]">
                        {strat.versions.map((ver) => (
                          <div key={ver.id} className="text-[11px] text-[var(--muted)]">
                            <span className="font-medium text-[var(--text-2)]">
                              v{ver.version_number}
                            </span>{" "}
                            · {ver.name} · {ver.rules.length} rules · Edge:{" "}
                            {ver.has_backtested_edge ? "Yes" : "No"}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
