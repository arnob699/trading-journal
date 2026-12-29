"use client";

import React, { useState } from "react";
import Link from "next/link";
import { CheckCircle2, Flame, ShieldCheck } from "lucide-react";

export function HomeStreakBanner({
  todayDhaka,
  initialClaimedToday,
  initialLoginCurrent,
  initialLoginLongest,
  feedbackCurrent,
}: {
  todayDhaka: string;
  initialClaimedToday: boolean;
  initialLoginCurrent: number;
  initialLoginLongest: number;
  feedbackCurrent: number;
}) {
  const [claimedToday, setClaimedToday] = useState(initialClaimedToday);
  const [loginCurrent, setLoginCurrent] = useState(initialLoginCurrent);
  const [loginLongest, setLoginLongest] = useState(initialLoginLongest);
  const [claiming, setClaiming] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleClaim = async () => {
    if (claimedToday || claiming) return;
    setClaiming(true);
    setError(null);
    try {
      const res = await fetch("/api/streaks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "claim" }),
      });
      const json = await res.json();
      if (!res.ok) {
        if (res.status === 409) {
          setClaimedToday(true);
        } else {
          setError(json.error ?? "Failed to claim streak");
        }
        return;
      }
      setClaimedToday(true);
      setLoginCurrent(json.claim?.current_streak ?? loginCurrent + 1);
      setLoginLongest(
        Math.max(loginLongest, json.claim?.longest_streak ?? loginCurrent + 1)
      );
    } catch {
      setError("Network error while claiming streak.");
    } finally {
      setClaiming(false);
    }
  };

  return (
    <div className="border border-[var(--border)] bg-[var(--surface)] rounded-[6px] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
      <div className="flex flex-wrap items-center gap-3 tabular">
        <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-[4px] border border-[var(--accent-border)] bg-[var(--accent-tint)] text-[var(--accent)] font-semibold">
          <ShieldCheck className="w-3.5 h-3.5" />
          <span>Discipline Streak: {feedbackCurrent}d</span>
        </span>
        <span className="text-[var(--text-2)]">
          Check-In ({todayDhaka}):{" "}
          <strong className="text-[var(--text)]">{loginCurrent}d</strong> · Best:{" "}
          <strong className="text-[var(--text)]">{loginLongest}d</strong>
        </span>
        {error && <span className="text-[var(--loss)]">{error}</span>}
      </div>

      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={claimedToday || claiming}
          onClick={handleClaim}
          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-[4px] font-medium ${
            claimedToday
              ? "border border-[var(--border)] bg-[var(--subtle)] text-[var(--text-2)]"
              : "bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)]"
          }`}
        >
          {claimedToday ? (
            <>
              <CheckCircle2 className="w-3.5 h-3.5 text-[var(--accent)]" />
              <span>Claimed Today</span>
            </>
          ) : (
            <>
              <Flame className="w-3.5 h-3.5" />
              <span>{claiming ? "Claiming..." : "Claim Streak"}</span>
            </>
          )}
        </button>

        <Link
          href="/rewards"
          className="px-2.5 py-1 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text-2)] hover:text-[var(--text)]"
        >
          Badges &amp; Frames
        </Link>
      </div>
    </div>
  );
}
