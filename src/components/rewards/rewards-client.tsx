"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  Award,
  CalendarCheck,
  Check,
  CheckCircle2,
  Flame,
  Info,
  Lock,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import {
  BADGE_CATALOG,
  getFrameBorderClass,
} from "@/lib/streaks/badges";
import { formatDhakaDisplay } from "@/lib/time/dhaka";
import type { Profile, UserBadge } from "@/lib/types/database";

interface ClaimRow {
  id: string;
  claim_date: string;
  claimed_at: string;
}

export function RewardsClient({
  profile,
  todayDhaka,
  initialClaimedToday,
  initialLoginCurrent,
  initialLoginLongest,
  initialLastClaimedDate,
  initialFeedbackCurrent,
  initialFeedbackLongest,
  initialBadges,
  initialClaims,
}: {
  profile: Profile;
  todayDhaka: string;
  initialClaimedToday: boolean;
  initialLoginCurrent: number;
  initialLoginLongest: number;
  initialLastClaimedDate: string | null;
  initialFeedbackCurrent: number;
  initialFeedbackLongest: number;
  initialBadges: UserBadge[];
  initialClaims: ClaimRow[];
}) {
  const [claimedToday, setClaimedToday] = useState(initialClaimedToday);
  const [loginCurrent, setLoginCurrent] = useState(initialLoginCurrent);
  const [loginLongest, setLoginLongest] = useState(initialLoginLongest);
  const [lastClaimedDate, setLastClaimedDate] = useState<string | null>(
    initialLastClaimedDate
  );
  const [badges, setBadges] = useState<UserBadge[]>(initialBadges);
  const [claims, setClaims] = useState<ClaimRow[]>(initialClaims);
  const [activeFrame, setActiveFrame] = useState<string | null>(
    profile.active_frame_code ?? null
  );

  const [claiming, setClaiming] = useState(false);
  const [equipping, setEquipping] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const unlockedMap = useMemo(() => {
    const map = new Map<string, UserBadge>();
    for (const b of badges) {
      map.set(b.badge_code, b);
    }
    return map;
  }, [badges]);

  const disciplineEntries = useMemo(
    () => BADGE_CATALOG.filter((b) => b.category === "feedback_streak"),
    []
  );
  const loginEntries = useMemo(
    () => BADGE_CATALOG.filter((b) => b.category === "login_streak"),
    []
  );

  const handleClaimToday = async () => {
    if (claimedToday || claiming) return;
    setClaiming(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/streaks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "claim" }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error ?? "Failed to claim login streak.");
        if (res.status === 409) {
          setClaimedToday(true);
        }
        return;
      }

      const c = json.claim as {
        today_dhaka: string;
        current_streak: number;
        longest_streak: number;
        last_claimed_date: string;
        newly_unlocked_count?: number;
      };
      setClaimedToday(true);
      setLoginCurrent(c.current_streak);
      setLoginLongest(c.longest_streak);
      setLastClaimedDate(c.last_claimed_date);
      if (Array.isArray(json.badges)) {
        setBadges(json.badges);
      }
      setClaims((prev) => [
        {
          id: `claim-${Date.now()}`,
          claim_date: c.today_dhaka,
          claimed_at: new Date().toISOString(),
        },
        ...prev.filter((row) => row.claim_date !== c.today_dhaka),
      ]);
      setNotice(
        c.newly_unlocked_count && c.newly_unlocked_count > 0
          ? `Claimed ${c.today_dhaka}. Unlocked ${c.newly_unlocked_count} new check-in milestone(s).`
          : `Claimed login streak for ${c.today_dhaka} (Asia/Dhaka).`
      );
    } catch {
      setError("Network error while claiming login streak.");
    } finally {
      setClaiming(false);
    }
  };

  const handleSelectFrame = async (frameCode: string | null) => {
    if (equipping !== null) return;
    const nextCode = activeFrame === frameCode ? null : frameCode;
    setEquipping(frameCode ?? "clear");
    setError(null);
    try {
      const res = await fetch("/api/streaks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "select_frame", frame_code: nextCode }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error ?? "Could not update profile frame.");
        return;
      }
      setActiveFrame(json.activeFrameCode ?? null);
      setNotice(
        json.activeFrameCode
          ? "Profile frame equipped. Visible in Public Chat & Trader Profile."
          : "Profile frame cleared."
      );
    } catch {
      setError("Network error while updating profile frame.");
    } finally {
      setEquipping(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h1 className="text-base font-semibold text-[var(--text)]">
            Consistency Streaks, Badges &amp; Frames
          </h1>
          <p className="text-xs text-[var(--muted)] mt-0.5">
            Rewards recognize daily feedback discipline first and daily Asia/Dhaka check-ins second.
          </p>
        </div>

        <Link
          href="/feedback"
          className="px-3 py-1.5 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] text-xs font-medium text-[var(--text)] hover:bg-[var(--subtle)]"
        >
          Go to Daily Feedback
        </Link>
      </div>

      {/* Explicit Non-Monetary Fairness Notice */}
      <div className="border border-[var(--border)] bg-[var(--surface)] rounded-[6px] p-3 text-xs text-[var(--text-2)] flex items-start gap-2">
        <Info className="w-4 h-4 text-[var(--accent)] shrink-0 mt-0.5" />
        <span>
          Trade count, lot size, and P&amp;L are never rewarded. Badges and frames have no cash value, cannot be backdated, and never affect leaderboard rank.
        </span>
      </div>

      {error && (
        <div className="p-2.5 rounded-[4px] border border-[var(--loss-border)] bg-[var(--loss-bg)] text-[var(--loss)] text-xs">
          {error}
        </div>
      )}
      {notice && (
        <div className="p-2.5 rounded-[4px] border border-[var(--accent-border)] bg-[var(--accent-tint)] text-[var(--accent)] text-xs">
          {notice}
        </div>
      )}

      {/* Top Row: One-Tap Claim Card + Profile Frame Preview */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-7 border border-[var(--border)] bg-[var(--surface)] rounded-[6px] p-4 flex flex-col justify-between gap-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="text-[11px] uppercase tracking-wide text-[var(--muted)] font-semibold">
                Trading Day Check-In ({todayDhaka} Asia/Dhaka)
              </div>
              <div className="flex items-baseline gap-4 mt-2 tabular">
                <div>
                  <span className="text-2xl font-semibold text-[var(--text)]">
                    {loginCurrent}
                  </span>
                  <span className="text-xs text-[var(--muted)] ml-1">
                    day{loginCurrent === 1 ? "" : "s"} current
                  </span>
                </div>
                <div className="text-xs text-[var(--text-2)]">
                  Longest preserved:{" "}
                  <strong className="text-[var(--text)]">{loginLongest}d</strong>
                </div>
              </div>
              <p className="text-[11px] text-[var(--muted)] mt-1">
                Missing an Asia/Dhaka calendar day resets current check-in streak to 0 while keeping your longest streak forever.
              </p>
            </div>

            <button
              type="button"
              disabled={claimedToday || claiming}
              onClick={handleClaimToday}
              className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-[4px] text-xs font-medium transition-colors ${
                claimedToday
                  ? "border border-[var(--accent-border)] bg-[var(--accent-tint)] text-[var(--accent)] cursor-default"
                  : "bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)]"
              } disabled:opacity-75`}
            >
              {claimedToday ? (
                <>
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Claimed for Today</span>
                </>
              ) : (
                <>
                  <Flame className="w-4 h-4" />
                  <span>{claiming ? "Claiming..." : "Claim Today's Streak"}</span>
                </>
              )}
            </button>
          </div>

          <div className="border-t border-[var(--border-soft)] pt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--muted)] tabular">
            <span>
              Last claim: {lastClaimedDate ?? "None yet"}
            </span>
            <span>Validated by server clock (UTC+6)</span>
          </div>
        </div>

        {/* Identity Preview with Active Frame */}
        <div className="lg:col-span-5 border border-[var(--border)] bg-[var(--surface)] rounded-[6px] p-4 flex flex-col justify-between gap-3">
          <div>
            <div className="text-[11px] uppercase tracking-wide text-[var(--muted)] font-semibold">
              Public Room &amp; Profile Preview
            </div>
            <div
              className={`mt-3 p-3 rounded-[6px] bg-[var(--subtle)] ${getFrameBorderClass(
                activeFrame
              )}`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-[var(--text)]">
                  @{profile.username}
                </span>
                {initialFeedbackCurrent > 0 && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[4px] bg-[var(--accent)] text-[var(--accent-fg)] text-[11px] font-semibold tabular">
                    <ShieldCheck className="w-3 h-3" />
                    <span>{initialFeedbackCurrent}d Discipline</span>
                  </span>
                )}
              </div>
              <div className="text-[11px] text-[var(--muted)] mt-1">
                {activeFrame
                  ? `Active frame: ${activeFrame}`
                  : "Default border frame — equip any unlocked milestone below"}
              </div>
            </div>
          </div>

          {activeFrame && (
            <button
              type="button"
              onClick={() => handleSelectFrame(null)}
              disabled={equipping !== null}
              className="self-start px-2.5 py-1 rounded-[4px] border border-[var(--border)] text-xs text-[var(--text-2)] hover:bg-[var(--subtle)]"
            >
              Remove Equipped Frame
            </button>
          )}
        </div>
      </div>

      {/* Section 1 (Prominent): Consecutive On-Time Daily Feedback Badges */}
      <div className="border-2 border-[var(--accent-border)] bg-[var(--surface)] rounded-[6px] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--text)]">
              <ShieldCheck className="w-4 h-4 text-[var(--accent)]" />
              <span>Discipline Badges — Consecutive On-Time Daily Feedback</span>
            </div>
            <p className="text-xs text-[var(--muted)] mt-0.5">
              Most prominent rank-independent honor. Unlocked only when you log daily feedback on time (23:00–02:00 Asia/Dhaka or clean consecutive days without missed flags).
            </p>
          </div>
          <div className="text-xs tabular flex items-center gap-3">
            <span className="px-2.5 py-1 rounded-[4px] bg-[var(--accent-tint)] border border-[var(--accent-border)] text-[var(--accent)] font-semibold">
              Current: {initialFeedbackCurrent}d
            </span>
            <span className="text-[var(--text-2)]">
              Best: <strong className="text-[var(--text)]">{initialFeedbackLongest}d</strong>
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
          {disciplineEntries.map((item) => {
            const unlocked = unlockedMap.get(item.badgeCode);
            const isEquipped = activeFrame === item.frameCode;
            const progress = Math.min(
              100,
              Math.round((Math.max(initialFeedbackCurrent, initialFeedbackLongest) / item.thresholdDays) * 100)
            );

            return (
              <div
                key={item.badgeCode}
                className={`p-3 rounded-[6px] space-y-2 text-xs flex flex-col justify-between ${
                  unlocked
                    ? `bg-[var(--accent-tint)]/50 ${getFrameBorderClass(item.frameCode)}`
                    : "border border-[var(--border)] bg-[var(--subtle)] opacity-85"
                }`}
              >
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-1">
                    <span className="inline-flex items-center gap-1 font-semibold text-[var(--text)]">
                      {unlocked ? (
                        <Sparkles className="w-3.5 h-3.5 text-[var(--accent)]" />
                      ) : (
                        <Lock className="w-3.5 h-3.5 text-[var(--muted)]" />
                      )}
                      <span>{item.title}</span>
                    </span>
                    <span className="text-[11px] font-medium tabular text-[var(--accent)]">
                      {item.thresholdDays}d
                    </span>
                  </div>
                  <p className="text-[11px] text-[var(--muted)]">
                    {item.subtitle}
                  </p>
                  <div className="text-[11px] text-[var(--text-2)]">
                    Frame: <strong>{item.frameName}</strong>
                  </div>
                </div>

                {unlocked ? (
                  <div className="space-y-1.5 pt-1">
                    <div className="text-[10px] text-[var(--muted)] tabular">
                      Unlocked {formatDhakaDisplay(unlocked.unlocked_at)}
                    </div>
                    <button
                      type="button"
                      disabled={equipping !== null}
                      onClick={() => handleSelectFrame(item.frameCode)}
                      className={`w-full py-1 rounded-[4px] text-[11px] font-medium ${
                        isEquipped
                          ? "bg-[var(--accent)] text-[var(--accent-fg)]"
                          : "border border-[var(--accent-border)] bg-[var(--surface)] text-[var(--accent)] hover:bg-[var(--accent-tint)]"
                      }`}
                    >
                      {isEquipped ? "Equipped" : "Equip Frame"}
                    </button>
                  </div>
                ) : (
                  <div className="space-y-1 pt-1">
                    <div className="h-1.5 rounded-[2px] bg-[var(--border)] overflow-hidden">
                      <div
                        className="h-full bg-[var(--accent)]"
                        style={{ width: `${progress}%` }}
                      />
                    </div>
                    <div className="text-[10px] text-[var(--muted)] tabular">
                      {Math.max(initialFeedbackCurrent, initialFeedbackLongest)} / {item.thresholdDays}d
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Section 2 (Secondary): Daily Login Check-In Badges */}
      <div className="border border-[var(--border)] bg-[var(--surface)] rounded-[6px] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--text)]">
              <Award className="w-4 h-4 text-[var(--muted)]" />
              <span>Check-In Badges — Daily Login Streak</span>
            </div>
            <p className="text-xs text-[var(--muted)] mt-0.5">
              Unlocks secondary neutral trims at 3, 7, 30, 100, and 365 consecutive Asia/Dhaka check-in days.
            </p>
          </div>
          <div className="text-xs tabular text-[var(--text-2)]">
            Current: <strong className="text-[var(--text)]">{loginCurrent}d</strong> · Longest:{" "}
            <strong className="text-[var(--text)]">{loginLongest}d</strong>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
          {loginEntries.map((item) => {
            const unlocked = unlockedMap.get(item.badgeCode);
            const isEquipped = activeFrame === item.frameCode;
            const best = Math.max(loginCurrent, loginLongest);
            const progress = Math.min(
              100,
              Math.round((best / item.thresholdDays) * 100)
            );

            return (
              <div
                key={item.badgeCode}
                className={`p-3 rounded-[6px] space-y-2 text-xs flex flex-col justify-between ${
                  unlocked
                    ? `bg-[var(--surface)] ${getFrameBorderClass(item.frameCode)}`
                    : "border border-[var(--border)] bg-[var(--subtle)] opacity-80"
                }`}
              >
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-1">
                    <span className="inline-flex items-center gap-1 font-semibold text-[var(--text)]">
                      {unlocked ? (
                        <Check className="w-3.5 h-3.5 text-[var(--text)]" />
                      ) : (
                        <Lock className="w-3.5 h-3.5 text-[var(--muted)]" />
                      )}
                      <span>{item.title}</span>
                    </span>
                    <span className="text-[11px] tabular text-[var(--muted)]">
                      {item.thresholdDays}d
                    </span>
                  </div>
                  <p className="text-[11px] text-[var(--muted)]">
                    {item.subtitle}
                  </p>
                  <div className="text-[11px] text-[var(--text-2)]">
                    Frame: {item.frameName}
                  </div>
                </div>

                {unlocked ? (
                  <div className="space-y-1.5 pt-1">
                    <div className="text-[10px] text-[var(--muted)] tabular">
                      Unlocked {formatDhakaDisplay(unlocked.unlocked_at)}
                    </div>
                    <button
                      type="button"
                      disabled={equipping !== null}
                      onClick={() => handleSelectFrame(item.frameCode)}
                      className={`w-full py-1 rounded-[4px] text-[11px] font-medium ${
                        isEquipped
                          ? "bg-[var(--text)] text-[var(--surface)]"
                          : "border border-[var(--border)] bg-[var(--subtle)] text-[var(--text)] hover:bg-[var(--surface)]"
                      }`}
                    >
                      {isEquipped ? "Equipped" : "Equip Frame"}
                    </button>
                  </div>
                ) : (
                  <div className="space-y-1 pt-1">
                    <div className="h-1.5 rounded-[2px] bg-[var(--border)] overflow-hidden">
                      <div
                        className="h-full bg-[var(--muted)]"
                        style={{ width: `${progress}%` }}
                      />
                    </div>
                    <div className="text-[10px] text-[var(--muted)] tabular">
                      {best} / {item.thresholdDays}d
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Recent Server-Validated Claim History */}
      <div className="border border-[var(--border)] bg-[var(--surface)] rounded-[6px] overflow-hidden text-xs">
        <div className="px-3.5 py-2 border-b border-[var(--border-soft)] bg-[var(--subtle)] font-semibold flex items-center gap-1.5">
          <CalendarCheck className="w-3.5 h-3.5 text-[var(--muted)]" />
          <span>Recent Daily Check-In Claims</span>
        </div>
        {claims.length === 0 ? (
          <div className="p-4 text-[var(--muted)]">
            No check-in claims yet. Tap &quot;Claim Today&apos;s Streak&quot; above to start your streak.
          </div>
        ) : (
          <div className="divide-y divide-[var(--border-soft)]">
            {claims.slice(0, 10).map((c) => (
              <div
                key={c.id}
                className="px-3.5 py-2 flex items-center justify-between tabular"
              >
                <span className="font-medium text-[var(--text)]">
                  {c.claim_date} (Asia/Dhaka)
                </span>
                <span className="text-[var(--muted)]">
                  Verified {formatDhakaDisplay(c.claimed_at)}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
