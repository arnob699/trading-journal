"use client";

import React, { useEffect, useState } from "react";
import { Clock, Lock } from "lucide-react";
import { formatCountdown } from "@/lib/time/dhaka";

export function CountdownBadge({
  lockAt,
  labelPrefix,
}: {
  lockAt: string | null | undefined;
  labelPrefix?: string;
}) {
  const [remainingMs, setRemainingMs] = useState<number>(() => {
    if (!lockAt) return 0;
    return Math.max(0, new Date(lockAt).getTime() - Date.now());
  });

  useEffect(() => {
    if (!lockAt) return;
    const update = () => {
      setRemainingMs(Math.max(0, new Date(lockAt).getTime() - Date.now()));
    };
    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, [lockAt]);

  if (!lockAt) {
    return (
      <span className="inline-flex items-center gap-1 text-[var(--muted)] tabular">
        <Clock className="w-3 h-3" />
        <span>Not closed</span>
      </span>
    );
  }

  if (remainingMs <= 0) {
    return (
      <span className="inline-flex items-center gap-1 text-[var(--muted)] tabular">
        <Lock className="w-3 h-3" />
        <span>{labelPrefix ? `${labelPrefix} locked` : "Locked"}</span>
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-1 text-[var(--accent)] font-medium tabular">
      <Clock className="w-3 h-3" />
      <span>
        {labelPrefix ? `${labelPrefix}: ` : ""}
        {formatCountdown(remainingMs)} left
      </span>
    </span>
  );
}
