"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Bell, Check } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { formatDhakaDisplay } from "@/lib/time/dhaka";
import type { AppNotification } from "@/lib/types/database";

export function NotificationsBell({ userId }: { userId: string }) {
  const [items, setItems] = useState<AppNotification[]>([]);
  const [open, setOpen] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/notifications");
      if (res.ok) {
        const json = await res.json();
        setItems(json.notifications ?? []);
      }
    } catch {
      // Ignore transient network errors
    }
  }, []);

  useEffect(() => {
    load();
    const supabase = createClient();
    const channel = supabase
      .channel(`notifications-${userId}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "notifications",
          filter: `user_id=eq.${userId}`,
        },
        () => {
          load();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [userId, load]);

  const unreadCount = items.filter((n) => !n.is_read).length;

  const markAllRead = async () => {
    await fetch("/api/notifications", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ all: true }),
    });
    setItems((prev) => prev.map((n) => ({ ...n, is_read: true })));
  };

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="relative p-1.5 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text-2)] hover:text-[var(--text)]"
        aria-label="Notifications"
      >
        <Bell className="w-3.5 h-3.5" />
        {unreadCount > 0 && (
          <span className="absolute -top-1 -right-1 min-w-[14px] h-[14px] px-0.5 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-[10px] font-semibold flex items-center justify-center tabular">
            {unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 mt-1.5 w-80 max-w-[90vw] border border-[var(--border)] bg-[var(--surface)] rounded-[6px] z-50 text-xs overflow-hidden shadow-sm">
          <div className="px-3 py-2 border-b border-[var(--border-soft)] bg-[var(--subtle)] flex items-center justify-between">
            <span className="font-semibold text-[var(--text)]">
              Notifications
            </span>
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={markAllRead}
                className="text-[var(--accent)] hover:underline inline-flex items-center gap-1"
              >
                <Check className="w-3 h-3" />
                <span>Mark all read</span>
              </button>
            )}
          </div>

          <div className="max-h-72 overflow-y-auto divide-y divide-[var(--border-soft)]">
            {items.length === 0 ? (
              <div className="p-4 text-center text-[var(--muted)]">
                No notifications yet. Feedback reminders arrive at 23:00 and 01:30 BST.
              </div>
            ) : (
              items.map((n) => (
                <div
                  key={n.id}
                  className={`p-2.5 space-y-1 ${
                    !n.is_read ? "bg-[var(--accent-tint)]/40" : ""
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-[var(--text)]">
                      {n.title}
                    </span>
                    {!n.is_read && (
                      <span className="w-1.5 h-1.5 rounded-full bg-[var(--accent)] shrink-0" />
                    )}
                  </div>
                  <p className="text-[var(--text-2)]">{n.body}</p>
                  <div className="flex items-center justify-between text-[11px] text-[var(--muted)] tabular">
                    <span>{formatDhakaDisplay(n.created_at)}</span>
                    {n.type.startsWith("feedback") && (
                      <Link
                        href="/feedback"
                        onClick={() => setOpen(false)}
                        className="text-[var(--accent)] hover:underline"
                      >
                        Open Feedback →
                      </Link>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
