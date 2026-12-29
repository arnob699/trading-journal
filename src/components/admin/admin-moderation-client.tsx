"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle, ArrowLeft, Pin, PinOff, Trash2, VolumeX } from "lucide-react";
import { formatDhakaDisplay } from "@/lib/time/dhaka";

interface DirectMsgMod {
  id: string;
  sender_username: string;
  recipient_username: string;
  body: string | null;
  image_url: string | null;
  created_at: string;
}

interface PublicMsgMod {
  id: string;
  user_id: string;
  username: string;
  body: string | null;
  image_url: string | null;
  is_pinned: boolean;
  created_at: string;
}

interface ReportMod {
  id: string;
  chat_type: string;
  reporter_username: string;
  reported_username: string;
  reason: string;
  message_snapshot: string | null;
  created_at: string;
}

interface MutedUserMod {
  id: string;
  username: string;
  public_chat_muted_until: string;
  public_chat_mute_reason: string | null;
}

export function AdminModerationClient() {
  const [directMessages, setDirectMessages] = useState<DirectMsgMod[]>([]);
  const [publicMessages, setPublicMessages] = useState<PublicMsgMod[]>([]);
  const [reports, setReports] = useState<ReportMod[]>([]);
  const [mutedUsers, setMutedUsers] = useState<MutedUserMod[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    const res = await fetch("/api/admin/moderation");
    if (res.ok) {
      const json = await res.json();
      setDirectMessages(json.directMessages ?? []);
      setPublicMessages(json.publicMessages ?? []);
      setReports(json.reports ?? []);
      setMutedUsers(json.mutedUsers ?? []);
    }
    setLoading(false);
  };

  useEffect(() => {
    load();
  }, []);

  const deleteMessage = async (
    table: "direct_messages" | "public_messages",
    recordId: string
  ) => {
    const reason = window.prompt("Enter reason for removing this message:");
    if (!reason || !reason.trim()) return;
    setError(null);
    const res = await fetch("/api/admin/records", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ table, record_id: recordId, reason: reason.trim() }),
    });
    if (!res.ok) {
      const json = await res.json().catch(() => ({}));
      setError(json.error ?? "Failed to remove message.");
      return;
    }
    await load();
  };

  const togglePin = async (msg: PublicMsgMod) => {
    const reason = window.prompt(
      msg.is_pinned ? "Reason for unpinning:" : "Reason for pinning announcement:",
      msg.is_pinned ? "Announcement ended" : "Important notice"
    );
    if (!reason || !reason.trim()) return;
    setError(null);
    const res = await fetch("/api/admin/moderation", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: msg.is_pinned ? "unpin" : "pin",
        message_id: msg.id,
        reason: reason.trim(),
      }),
    });
    if (!res.ok) {
      const json = await res.json().catch(() => ({}));
      setError(json.error ?? "Failed to update pin status.");
      return;
    }
    await load();
  };

  const muteTrader = async (userId: string, username: string) => {
    const hoursStr = window.prompt(
      `Mute @${username} from public chat for how many hours? (1-720)`,
      "24"
    );
    const hours = Number(hoursStr);
    if (!hoursStr || !Number.isFinite(hours) || hours < 1 || hours > 720) return;
    const reason = window.prompt(`Reason for muting @${username}:`);
    if (!reason || !reason.trim()) return;

    setError(null);
    const res = await fetch("/api/admin/moderation", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "mute",
        target_user_id: userId,
        duration_hours: hours,
        reason: reason.trim(),
      }),
    });
    if (!res.ok) {
      const json = await res.json().catch(() => ({}));
      setError(json.error ?? "Failed to mute user.");
      return;
    }
    await load();
  };

  const unmuteTrader = async (userId: string, username: string) => {
    const reason = window.prompt(`Reason for unmuting @${username}:`, "Mute lifted");
    if (!reason || !reason.trim()) return;
    setError(null);
    const res = await fetch("/api/admin/moderation", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "unmute",
        target_user_id: userId,
        reason: reason.trim(),
      }),
    });
    if (!res.ok) {
      const json = await res.json().catch(() => ({}));
      setError(json.error ?? "Failed to unmute user.");
      return;
    }
    await load();
  };

  return (
    <div className="space-y-4">
      <div>
        <Link
          href="/admin"
          className="inline-flex items-center gap-1 text-xs text-[var(--muted)] hover:text-[var(--text)]"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to Admin Console</span>
        </Link>
        <h1 className="text-base font-semibold text-[var(--text)] mt-1">
          Chat Moderation &amp; Reports
        </h1>
        <p className="text-xs text-[var(--muted)]">
          Non-expired messages only (all messages &amp; report copies auto-delete permanently after 7 days).
        </p>
      </div>

      {error && (
        <div className="p-2.5 rounded-[4px] border border-[var(--loss-border)] bg-[var(--loss-bg)] text-[var(--loss)] text-xs flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <div className="text-xs text-[var(--muted)]">Loading moderation feed...</div>
      ) : (
        <div className="space-y-4 text-xs">
          {/* Active Public Chat Mutes */}
          {mutedUsers.length > 0 && (
            <div className="border border-[var(--border)] bg-[var(--surface)] rounded-[6px] overflow-hidden">
              <div className="px-3.5 py-2 bg-[var(--subtle)] border-b border-[var(--border-soft)] font-semibold">
                Currently Muted in Public Chat ({mutedUsers.length})
              </div>
              <div className="divide-y divide-[var(--border-soft)]">
                {mutedUsers.map((mu) => (
                  <div key={mu.id} className="p-3 flex items-center justify-between gap-2">
                    <div>
                      <span className="font-medium">@{mu.username}</span>{" "}
                      <span className="text-[var(--muted)] tabular">
                        until {formatDhakaDisplay(mu.public_chat_muted_until)}
                      </span>
                      {mu.public_chat_mute_reason && (
                        <div className="text-[var(--warn)] mt-0.5">
                          Reason: {mu.public_chat_mute_reason}
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => unmuteTrader(mu.id, mu.username)}
                      className="px-2.5 py-1 rounded-[4px] border border-[var(--border)] bg-[var(--subtle)] hover:bg-[var(--surface)] font-medium"
                    >
                      Unmute
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
          {/* Reports */}
          <div className="border border-[var(--border)] bg-[var(--surface)] rounded-[6px] overflow-hidden">
            <div className="px-3.5 py-2 bg-[var(--subtle)] border-b border-[var(--border-soft)] font-semibold">
              Active Reports ({reports.length})
            </div>
            <div className="divide-y divide-[var(--border-soft)]">
              {reports.length === 0 ? (
                <div className="p-4 text-[var(--muted)]">No active reports.</div>
              ) : (
                reports.map((r) => (
                  <div key={r.id} className="p-3 space-y-1">
                    <div className="flex justify-between">
                      <span className="font-medium">
                        @{r.reporter_username} reported @{r.reported_username} ({r.chat_type})
                      </span>
                      <span className="text-[var(--muted)] tabular">
                        {formatDhakaDisplay(r.created_at)}
                      </span>
                    </div>
                    <div className="text-[var(--warn)]">Reason: {r.reason}</div>
                    <div className="text-[var(--text-2)]">
                      Snapshot: {r.message_snapshot}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* 1-on-1 Direct Chats */}
          <div className="border border-[var(--border)] bg-[var(--surface)] rounded-[6px] overflow-hidden">
            <div className="px-3.5 py-2 bg-[var(--subtle)] border-b border-[var(--border-soft)] font-semibold">
              1-on-1 Direct Messages ({directMessages.length})
            </div>
            <div className="divide-y divide-[var(--border-soft)] max-h-96 overflow-y-auto">
              {directMessages.length === 0 ? (
                <div className="p-4 text-[var(--muted)]">No active direct messages.</div>
              ) : (
                directMessages.map((m) => (
                  <div key={m.id} className="p-3 flex items-start justify-between gap-2">
                    <div className="space-y-1">
                      <div className="font-medium">
                        @{m.sender_username} → @{m.recipient_username}{" "}
                        <span className="text-[11px] text-[var(--muted)] tabular">
                          {formatDhakaDisplay(m.created_at)}
                        </span>
                      </div>
                      {m.body && <div className="text-[var(--text-2)]">{m.body}</div>}
                      {m.image_url && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={m.image_url} alt="Chat upload" className="h-20 rounded-[3px] border border-[var(--border)]" />
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => deleteMessage("direct_messages", m.id)}
                      className="p-1 text-[var(--muted)] hover:text-[var(--text)]"
                      title="Delete message"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Public Messages (also moderated here) */}
          <div className="border border-[var(--border)] bg-[var(--surface)] rounded-[6px] overflow-hidden">
            <div className="px-3.5 py-2 bg-[var(--subtle)] border-b border-[var(--border-soft)] font-semibold">
              Public Room Messages ({publicMessages.length})
            </div>
            <div className="divide-y divide-[var(--border-soft)] max-h-80 overflow-y-auto">
              {publicMessages.length === 0 ? (
                <div className="p-4 text-[var(--muted)]">No active public messages.</div>
              ) : (
                publicMessages.map((m) => (
                  <div key={m.id} className="p-3 flex items-start justify-between gap-2">
                    <div className="space-y-1">
                      <div className="font-medium flex flex-wrap items-center gap-1.5">
                        <span>@{m.username}</span>
                        {m.is_pinned && (
                          <span className="px-1.5 py-0.5 rounded-[3px] border border-[var(--accent-border)] bg-[var(--accent-tint)] text-[var(--accent)] text-[10px]">
                            Pinned
                          </span>
                        )}
                        <span className="text-[11px] text-[var(--muted)] tabular">
                          {formatDhakaDisplay(m.created_at)}
                        </span>
                      </div>
                      {m.body && <div className="text-[var(--text-2)]">{m.body}</div>}
                      {m.image_url && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={m.image_url} alt="Public upload" className="h-20 rounded-[3px] border border-[var(--border)]" />
                      )}
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => togglePin(m)}
                        className="p-1 text-[var(--muted)] hover:text-[var(--accent)]"
                        title={m.is_pinned ? "Unpin announcement" : "Pin announcement"}
                      >
                        {m.is_pinned ? (
                          <PinOff className="w-3.5 h-3.5" />
                        ) : (
                          <Pin className="w-3.5 h-3.5" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => muteTrader(m.user_id, m.username)}
                        className="p-1 text-[var(--muted)] hover:text-[var(--warn)]"
                        title="Mute user in public chat"
                      >
                        <VolumeX className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteMessage("public_messages", m.id)}
                        className="p-1 text-[var(--muted)] hover:text-[var(--loss)]"
                        title="Delete message"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
