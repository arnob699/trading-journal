"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { CheckCircle2, Clock } from "lucide-react";
import { formatCountdown } from "@/lib/time/dhaka";
import { getActiveFeedbackWindow } from "@/lib/feedback/window";

export function HomeFeedbackBanner({
  submittedDates,
}: {
  submittedDates: string[];
}) {
  const [now, setNow] = useState<Date>(() => new Date());

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);

  const win = getActiveFeedbackWindow(now);
  const submitted = submittedDates.includes(win.activeDate);
  const remainingMs = win.isOpen
    ? win.closesAt.getTime() - now.getTime()
    : win.opensAt.getTime() - now.getTime();

  return (
    <div
      className={`border rounded-[6px] p-3 flex flex-wrap items-center justify-between gap-2 text-xs ${
        win.isOpen && !submitted
          ? "border-[var(--accent-border)] bg-[var(--accent-tint)]"
          : "border-[var(--border)] bg-[var(--surface)]"
      }`}
    >
      <div className="flex items-center gap-2 min-w-0">
        {submitted ? (
          <CheckCircle2 className="w-4 h-4 text-[var(--accent)] shrink-0" />
        ) : (
          <Clock className="w-4 h-4 text-[var(--accent)] shrink-0" />
        )}
        <div className="min-w-0">
          <div className="font-medium text-[var(--text)]">
            {win.isOpen
              ? submitted
                ? `Daily Feedback Logged for ${win.activeDate}`
                : `Daily Feedback Window Open (${win.activeDate})`
              : `Next Feedback Window Opens at 23:00 BST (${win.activeDate})`}
          </div>
          <div className="text-[11px] text-[var(--muted)] tabular">
            {win.isOpen
              ? `Closes at 02:00 BST · ${formatCountdown(remainingMs)} left`
              : `Opens in ${formatCountdown(remainingMs)}`}
          </div>
        </div>
      </div>

      <Link
        href="/feedback"
        className={`px-3 py-1.5 rounded-[4px] font-medium shrink-0 ${
          win.isOpen && !submitted
            ? "bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)]"
            : "border border-[var(--border)] bg-[var(--subtle)] text-[var(--text)]"
        }`}
      >
        {win.isOpen
          ? submitted
            ? "Edit Feedback"
            : "Submit Feedback"
          : "Feedback & Discipline"}
      </Link>
    </div>
  );
}
