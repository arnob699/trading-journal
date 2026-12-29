"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  Ban,
  Clock,
  EyeOff,
  Flag,
  Globe,
  ImagePlus,
  Info,
  Pin,
  PinOff,
  Reply,
  Send,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  VolumeX,
  X,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import {
  getFeaturedAuthorBadges,
  getFrameBorderClass,
} from "@/lib/streaks/badges";
import { formatDhakaDisplay } from "@/lib/time/dhaka";
import type { Profile, PublicChatMessageItem } from "@/lib/types/database";

const ROOM_RULES = [
  "Keep discussions respectful and constructive around process, discipline, and setups.",
  "Never share account numbers, broker/prop firm balances, lot sizes, money P&L, or personal details.",
  "No spam, signal selling, referral links, or solicitation.",
  "Rate limit applies automatically (max 5 messages per 15 seconds).",
  "Every message and image — including pinned announcements — auto-deletes after 7 days.",
];

function formatExpiryShort(expiresAtIso: string): string {
  const diffMs = new Date(expiresAtIso).getTime() - Date.now();
  if (diffMs <= 0) return "Expiring";
  const hours = Math.floor(diffMs / (1000 * 60 * 60));
  if (hours >= 24) return `${Math.floor(hours / 24)}d left`;
  return `${Math.max(1, hours)}h left`;
}

export function PublicChatClient({ profile }: { profile: Profile }) {
  const isAdmin = profile.role === "admin";
  const [messages, setMessages] = useState<PublicChatMessageItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [blockedIds, setBlockedIds] = useState<Set<string>>(new Set());
  const [mutedUntil, setMutedUntil] = useState<string | null>(
    profile.public_chat_muted_until ?? null
  );
  const [muteReason, setMuteReason] = useState<string | null>(
    profile.public_chat_mute_reason ?? null
  );

  const [appearOffline, setAppearOffline] = useState<boolean>(
    Boolean(profile.appear_offline)
  );
  const [onlineIds, setOnlineIds] = useState<Set<string>>(new Set());

  const [showRules, setShowRules] = useState(true);
  const [replyTo, setReplyTo] = useState<{
    id: string;
    username: string;
    snippet: string;
  } | null>(null);

  const [composerBody, setComposerBody] = useState("");
  const [pendingImage, setPendingImage] = useState<{
    storage_path: string;
    signed_url: string | null;
  } | null>(null);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [sending, setSending] = useState(false);

  // Per-message inline actions (report, block, admin pin/mute/ban/delete)
  const [reportingId, setReportingId] = useState<string | null>(null);
  const [reportReason, setReportReason] = useState("");
  const [confirmBlockId, setConfirmBlockId] = useState<string | null>(null);

  const [adminAction, setAdminAction] = useState<{
    type: "pin" | "unpin" | "delete" | "mute" | "ban";
    messageId: string;
    targetUserId: string;
    targetUsername: string;
    hours?: number;
  } | null>(null);
  const [adminReason, setAdminReason] = useState("");
  const [adminBusy, setAdminBusy] = useState(false);

  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const feedEndRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const loadFeed = useCallback(async () => {
    try {
      const res = await fetch("/api/chat/public", { cache: "no-store" });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        setError(json.error ?? "Failed to load public room.");
        return;
      }
      const json = await res.json();
      setMessages(json.messages ?? []);
      setBlockedIds(new Set(json.blockedIds ?? []));
      setMutedUntil(json.mutedUntil ?? null);
      setMuteReason(json.muteReason ?? null);
    } catch {
      setError("Network error while loading public room.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadFeed();
  }, [loadFeed]);

  // Realtime Public Chat Messages + Presence (respecting Appear Offline)
  useEffect(() => {
    const supabase = createClient();

    const presenceChannel = supabase.channel("online-traders", {
      config: { presence: { key: profile.id } },
    });

    presenceChannel
      .on("presence", { event: "sync" }, () => {
        const state = presenceChannel.presenceState();
        setOnlineIds(new Set(Object.keys(state)));
      })
      .subscribe(async (status) => {
        if (status === "SUBSCRIBED") {
          if (!appearOffline) {
            await presenceChannel.track({
              user_id: profile.id,
              username: profile.username,
            });
          } else {
            await presenceChannel.untrack();
          }
        }
      });

    const msgChannel = supabase
      .channel(`public-chat-${profile.id}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "public_messages" },
        () => {
          loadFeed();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(presenceChannel);
      supabase.removeChannel(msgChannel);
    };
  }, [profile.id, profile.username, appearOffline, loadFeed]);

  // Keep presence timestamp updated when active
  useEffect(() => {
    const ping = () => {
      if (document.visibilityState === "visible" && !appearOffline) {
        fetch("/api/chat/presence", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({}),
        }).catch(() => {});
      }
    };
    ping();
    const timer = setInterval(ping, 60000);
    return () => clearInterval(timer);
  }, [appearOffline]);

  const visibleMessages = useMemo(
    () =>
      messages.filter((m) => {
        if (blockedIds.has(m.user_id)) return false;
        return new Date(m.expires_at).getTime() > Date.now();
      }),
    [messages, blockedIds]
  );

  const pinnedMessages = useMemo(
    () => visibleMessages.filter((m) => m.is_pinned),
    [visibleMessages]
  );

  const isCurrentlyMuted =
    Boolean(mutedUntil) && new Date(mutedUntil as string).getTime() > Date.now();

  const toggleAppearOffline = async () => {
    const next = !appearOffline;
    setAppearOffline(next);
    setError(null);
    const res = await fetch("/api/chat/presence", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ appear_offline: next }),
    });
    if (!res.ok) {
      setAppearOffline(!next);
      setError("Failed to update online status.");
    } else {
      setNotice(
        next ? "You now appear offline in public chat." : "Active status visible."
      );
    }
  };

  const handleImageSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setUploadingImage(true);
    setError(null);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const res = await fetch("/api/chat/upload", {
        method: "POST",
        body: formData,
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error ?? "Image upload failed.");
        return;
      }
      setPendingImage({
        storage_path: json.storage_path,
        signed_url: json.signed_url ?? null,
      });
    } catch {
      setError("Network error uploading image.");
    } finally {
      setUploadingImage(false);
    }
  };

  const handleSend = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (sending || isCurrentlyMuted) return;
    const trimmed = composerBody.trim();
    if (!trimmed && !pendingImage) return;

    setSending(true);
    setError(null);
    try {
      const res = await fetch("/api/chat/public", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          body: trimmed || null,
          image_storage_path: pendingImage?.storage_path ?? null,
          reply_to_id: replyTo?.id ?? null,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error ?? "Could not send public message.");
        return;
      }
      setComposerBody("");
      setPendingImage(null);
      setReplyTo(null);
      await loadFeed();
      setTimeout(() => {
        feedEndRef.current?.scrollIntoView({ behavior: "smooth" });
      }, 50);
    } catch {
      setError("Network error sending message.");
    } finally {
      setSending(false);
    }
  };

  const handleBlockUser = async (targetUserId: string, username: string) => {
    setError(null);
    const res = await fetch("/api/friends", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "block", target_user_id: targetUserId }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(json.error ?? "Failed to block trader.");
      return;
    }
    setBlockedIds((prev) => {
      const next = new Set(prev);
      next.add(targetUserId);
      return next;
    });
    setConfirmBlockId(null);
    setNotice(
      `Blocked @${username}. Their public messages are now hidden (manage blocks in Friends & Chat).`
    );
  };

  const handleSubmitReport = async (messageId: string) => {
    const trimmed = reportReason.trim();
    if (!trimmed) return;
    setError(null);
    const res = await fetch("/api/chat/report", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_type: "public",
        message_id: messageId,
        reason: trimmed,
      }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(json.error ?? "Failed to submit report.");
      return;
    }
    setReportingId(null);
    setReportReason("");
    setNotice("Public message reported to admin moderation.");
  };

  const handleAdminSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminAction || !adminReason.trim() || adminBusy) return;
    setAdminBusy(true);
    setError(null);

    try {
      let res: Response;
      if (adminAction.type === "delete") {
        res = await fetch("/api/admin/records", {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            table: "public_messages",
            record_id: adminAction.messageId,
            reason: adminReason.trim(),
          }),
        });
      } else if (adminAction.type === "ban") {
        res = await fetch(`/api/admin/traders/${adminAction.targetUserId}/ban`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "ban",
            reason: adminReason.trim(),
          }),
        });
      } else if (adminAction.type === "mute") {
        res = await fetch("/api/admin/moderation", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "mute",
            target_user_id: adminAction.targetUserId,
            duration_hours: adminAction.hours ?? 24,
            reason: adminReason.trim(),
          }),
        });
      } else {
        res = await fetch("/api/admin/moderation", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: adminAction.type,
            message_id: adminAction.messageId,
            reason: adminReason.trim(),
          }),
        });
      }

      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error ?? "Admin action failed.");
        return;
      }

      setNotice(`Admin action (${adminAction.type}) applied & logged.`);
      setAdminAction(null);
      setAdminReason("");
      await loadFeed();
    } finally {
      setAdminBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-base font-semibold text-[var(--text)] flex items-center gap-2">
            <Globe className="w-4 h-4 text-[var(--accent)]" />
            <span>Public Trader Room</span>
          </h1>
          <p className="text-xs text-[var(--muted)] mt-0.5">
            Real-time room for registered traders with earned discipline badges and active status.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowRules((v) => !v)}
            className="px-2.5 py-1.5 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] text-xs text-[var(--text-2)] hover:text-[var(--text)]"
          >
            {showRules ? "Hide Rules" : "Room Rules"}
          </button>
          <button
            type="button"
            onClick={toggleAppearOffline}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[4px] border text-xs font-medium ${
              appearOffline
                ? "border-[var(--accent-border)] bg-[var(--accent-tint)] text-[var(--accent)]"
                : "border-[var(--border)] bg-[var(--surface)] text-[var(--text-2)] hover:bg-[var(--subtle)]"
            }`}
          >
            <EyeOff className="w-3.5 h-3.5" />
            <span>{appearOffline ? "Appearing Offline" : "Appear Offline"}</span>
          </button>
        </div>
      </div>

      {/* Explicit Public Privacy Notice */}
      <div className="border border-[var(--warn-border)] bg-[var(--warn-bg)] text-[var(--warn)] rounded-[6px] p-3 text-xs flex items-start gap-2">
        <Info className="w-4 h-4 shrink-0 mt-0.5" />
        <div className="space-y-0.5">
          <p className="font-semibold">
            Messages here are public to every registered trader and admin.
          </p>
          <p>
            Do NOT post account credentials, broker/account balances, lot sizes, money P&amp;L, or personal details. All messages &amp; images — including pinned posts — permanently delete 7 days after sending.
          </p>
        </div>
      </div>

      {/* Posted Rules Card */}
      {showRules && (
        <div className="border border-[var(--border)] bg-[var(--surface)] rounded-[6px] p-3 text-xs space-y-1.5">
          <div className="font-semibold text-[var(--text)]">
            Posted Room Rules
          </div>
          <ul className="list-disc pl-4 space-y-0.5 text-[var(--text-2)]">
            {ROOM_RULES.map((rule) => (
              <li key={rule}>{rule}</li>
            ))}
          </ul>
        </div>
      )}

      {error && (
        <div className="p-2.5 rounded-[4px] border border-[var(--loss-border)] bg-[var(--loss-bg)] text-[var(--loss)] text-xs flex items-center justify-between gap-2">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)}>
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {notice && (
        <div className="p-2.5 rounded-[4px] border border-[var(--accent-border)] bg-[var(--accent-tint)] text-[var(--accent)] text-xs flex items-center justify-between gap-2">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)}>
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Pinned Announcements */}
      {pinnedMessages.length > 0 && (
        <div className="border border-[var(--accent-border)] bg-[var(--accent-tint)] rounded-[6px] p-3 space-y-2 text-xs">
          <div className="font-semibold text-[var(--accent)] flex items-center gap-1.5">
            <Pin className="w-3.5 h-3.5" />
            <span>Pinned Announcements ({pinnedMessages.length})</span>
          </div>
          <div className="space-y-2">
            {pinnedMessages.map((pm) => (
              <div
                key={`pinned-${pm.id}`}
                className="p-2.5 rounded-[4px] border border-[var(--accent-border)] bg-[var(--surface)] flex flex-wrap items-start justify-between gap-2"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    <span className="font-semibold text-[var(--text)]">
                      @{pm.author.username}
                    </span>
                    <span className="text-[var(--muted)] tabular">
                      {formatDhakaDisplay(pm.created_at)} ·{" "}
                      {formatExpiryShort(pm.expires_at)}
                    </span>
                  </div>
                  {pm.body && (
                    <p className="text-[var(--text)] whitespace-pre-wrap break-words">
                      {pm.body}
                    </p>
                  )}
                </div>
                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => {
                      setAdminAction({
                        type: "unpin",
                        messageId: pm.id,
                        targetUserId: pm.user_id,
                        targetUsername: pm.author.username,
                      });
                      setAdminReason("Announcement concluded");
                    }}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-[4px] border border-[var(--border)] bg-[var(--subtle)] text-[11px] text-[var(--text-2)]"
                  >
                    <PinOff className="w-3 h-3" />
                    <span>Unpin</span>
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Admin Action Modal/Bar */}
      {adminAction && isAdmin && (
        <form
          onSubmit={handleAdminSubmit}
          className="border border-[var(--accent-border)] bg-[var(--surface)] rounded-[6px] p-3 space-y-2 text-xs"
        >
          <div className="flex items-center justify-between">
            <span className="font-semibold text-[var(--text)] inline-flex items-center gap-1.5">
              <Shield className="w-3.5 h-3.5 text-[var(--accent)]" />
              <span>
                Admin Action: {adminAction.type.toUpperCase()} (@{adminAction.targetUsername})
              </span>
            </span>
            <button
              type="button"
              onClick={() => {
                setAdminAction(null);
                setAdminReason("");
              }}
              className="text-[var(--muted)]"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {adminAction.type === "mute" && (
              <select
                value={adminAction.hours ?? 24}
                onChange={(e) =>
                  setAdminAction((prev) =>
                    prev ? { ...prev, hours: Number(e.target.value) } : null
                  )
                }
                className="px-2 py-1.5 rounded-[4px] border border-[var(--border)] bg-[var(--bg)] text-xs"
              >
                <option value={1}>1 hour</option>
                <option value={6}>6 hours</option>
                <option value={24}>24 hours</option>
                <option value={72}>3 days</option>
                <option value={168}>7 days</option>
              </select>
            )}
            <input
              type="text"
              required
              value={adminReason}
              onChange={(e) => setAdminReason(e.target.value)}
              placeholder="Audit reason (required)..."
              maxLength={500}
              className="flex-1 min-w-[200px] px-2.5 py-1.5 rounded-[4px] border border-[var(--border)] bg-[var(--bg)] text-xs"
            />
            <button
              type="submit"
              disabled={adminBusy || !adminReason.trim()}
              className="px-3 py-1.5 rounded-[4px] bg-[var(--accent)] text-[var(--accent-fg)] font-medium disabled:opacity-60"
            >
              {adminBusy ? "Applying..." : "Confirm Action"}
            </button>
          </div>
        </form>
      )}

      {/* Room Message Stream + Composer */}
      <div className="border border-[var(--border)] bg-[var(--surface)] rounded-[6px] flex flex-col min-h-[480px] max-h-[72vh] overflow-hidden">
        <div className="px-4 py-2 border-b border-[var(--border)] bg-[var(--subtle)] flex items-center justify-between text-xs">
          <span className="font-semibold text-[var(--text)]">
            Live Stream ({visibleMessages.length} active messages)
          </span>
          <span className="text-[11px] text-[var(--muted)] inline-flex items-center gap-1 tabular">
            <Clock className="w-3 h-3" />
            <span>{onlineIds.size} visible active</span>
          </span>
        </div>

        <div className="flex-1 overflow-y-auto p-3.5 space-y-2.5">
          {loading ? (
            <div className="text-xs text-[var(--muted)]">
              Loading public chat...
            </div>
          ) : visibleMessages.length === 0 ? (
            <div className="text-xs text-[var(--muted)] py-10 text-center">
              No active messages from the last 7 days. Start a clean, process-focused discussion below.
            </div>
          ) : (
            visibleMessages.map((msg) => {
              const isMine = msg.user_id === profile.id;
              const authorActive =
                !msg.author.appear_offline && onlineIds.has(msg.author.id);
              const { topDiscipline, topLogin } = getFeaturedAuthorBadges(
                msg.author.badges ?? []
              );

              return (
                <div
                  key={msg.id}
                  className={`p-3 rounded-[6px] bg-[var(--subtle)]/50 space-y-1.5 text-xs ${getFrameBorderClass(
                    msg.author.active_frame_code
                  )}`}
                >
                  {/* Author Metadata Row */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        title={authorActive ? "Active now" : "Offline"}
                        className={`w-2 h-2 rounded-full shrink-0 ${
                          authorActive
                            ? "bg-[var(--accent)]"
                            : "bg-[var(--border)]"
                        }`}
                      />
                      <Link
                        href={`/traders/${msg.author.username}`}
                        className="font-semibold text-[var(--text)] hover:text-[var(--accent)]"
                      >
                        @{msg.author.username}
                      </Link>
                      {msg.author.role === "admin" && (
                        <span className="px-1.5 py-0.5 rounded-[3px] border border-[var(--accent-border)] bg-[var(--accent-tint)] text-[var(--accent)] text-[10px] font-semibold">
                          Admin
                        </span>
                      )}
                      {topDiscipline && (
                        <span
                          title={topDiscipline.subtitle}
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[3px] bg-[var(--accent)] text-[var(--accent-fg)] text-[10px] font-semibold"
                        >
                          <ShieldCheck className="w-2.5 h-2.5" />
                          <span>{topDiscipline.title}</span>
                        </span>
                      )}
                      {topLogin && (
                        <span
                          title={topLogin.subtitle}
                          className="px-1.5 py-0.5 rounded-[3px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text-2)] text-[10px]"
                        >
                          {topLogin.title}
                        </span>
                      )}
                      {msg.is_pinned && (
                        <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-[3px] border border-[var(--accent-border)] bg-[var(--accent-tint)] text-[var(--accent)] text-[10px]">
                          <Pin className="w-2.5 h-2.5" />
                          <span>Pinned</span>
                        </span>
                      )}
                    </div>

                    <span className="text-[10px] text-[var(--muted)] tabular">
                      {formatDhakaDisplay(msg.created_at)} ·{" "}
                      {formatExpiryShort(msg.expires_at)}
                    </span>
                  </div>

                  {/* Reply Reference */}
                  {msg.reply_preview && (
                    <div className="pl-2.5 border-l-2 border-[var(--accent-border)] text-[11px] text-[var(--muted)] truncate">
                      Replying to @{msg.reply_preview.username}:{" "}
                      {msg.reply_preview.body}
                    </div>
                  )}

                  {/* Body & Image */}
                  {msg.body && (
                    <p className="text-[var(--text)] whitespace-pre-wrap break-words leading-relaxed">
                      {msg.body}
                    </p>
                  )}

                  {msg.image_url && (
                    <a
                      href={msg.image_url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-block rounded-[4px] overflow-hidden border border-[var(--border)]"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={msg.image_url}
                        alt="Public chat attachment"
                        className="max-h-56 w-auto object-contain bg-[var(--surface)]"
                      />
                    </a>
                  )}

                  {/* Action Strip */}
                  <div className="flex flex-wrap items-center gap-2 pt-0.5 text-[11px] text-[var(--muted)]">
                    {!isCurrentlyMuted && (
                      <button
                        type="button"
                        onClick={() =>
                          setReplyTo({
                            id: msg.id,
                            username: msg.author.username,
                            snippet: (msg.body ?? "[image]").slice(0, 80),
                          })
                        }
                        className="inline-flex items-center gap-1 hover:text-[var(--text)]"
                      >
                        <Reply className="w-3 h-3" />
                        <span>Reply</span>
                      </button>
                    )}

                    {!isMine && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setReportingId(
                              reportingId === msg.id ? null : msg.id
                            );
                            setReportReason("");
                          }}
                          className="inline-flex items-center gap-1 hover:text-[var(--loss)]"
                        >
                          <Flag className="w-3 h-3" />
                          <span>Report</span>
                        </button>

                        {confirmBlockId === msg.user_id ? (
                          <button
                            type="button"
                            onClick={() =>
                              handleBlockUser(msg.user_id, msg.author.username)
                            }
                            className="px-1.5 py-0.5 rounded-[3px] bg-[var(--loss)] text-white text-[10px] font-medium"
                          >
                            Confirm Hide &amp; Block @{msg.author.username}
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmBlockId(msg.user_id)}
                            className="inline-flex items-center gap-1 hover:text-[var(--loss)]"
                          >
                            <Ban className="w-3 h-3" />
                            <span>Block</span>
                          </button>
                        )}
                      </>
                    )}

                    {isAdmin && (
                      <div className="ml-auto flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setAdminAction({
                              type: msg.is_pinned ? "unpin" : "pin",
                              messageId: msg.id,
                              targetUserId: msg.user_id,
                              targetUsername: msg.author.username,
                            });
                            setAdminReason(
                              msg.is_pinned ? "Unpin announcement" : "Pin announcement"
                            );
                          }}
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[3px] border border-[var(--border)] bg-[var(--surface)] hover:text-[var(--accent)]"
                        >
                          {msg.is_pinned ? (
                            <>
                              <PinOff className="w-3 h-3" />
                              <span>Unpin</span>
                            </>
                          ) : (
                            <>
                              <Pin className="w-3 h-3" />
                              <span>Pin</span>
                            </>
                          )}
                        </button>

                        {!isMine && (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setAdminAction({
                                  type: "mute",
                                  messageId: msg.id,
                                  targetUserId: msg.user_id,
                                  targetUsername: msg.author.username,
                                  hours: 24,
                                });
                                setAdminReason("");
                              }}
                              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[3px] border border-[var(--border)] bg-[var(--surface)] hover:text-[var(--warn)]"
                            >
                              <VolumeX className="w-3 h-3" />
                              <span>Mute</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setAdminAction({
                                  type: "ban",
                                  messageId: msg.id,
                                  targetUserId: msg.user_id,
                                  targetUsername: msg.author.username,
                                });
                                setAdminReason("");
                              }}
                              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[3px] border border-[var(--border)] bg-[var(--surface)] hover:text-[var(--loss)]"
                            >
                              <Ban className="w-3 h-3" />
                              <span>Ban</span>
                            </button>
                          </>
                        )}

                        <button
                          type="button"
                          onClick={() => {
                            setAdminAction({
                              type: "delete",
                              messageId: msg.id,
                              targetUserId: msg.user_id,
                              targetUsername: msg.author.username,
                            });
                            setAdminReason("");
                          }}
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[3px] border border-[var(--border)] bg-[var(--surface)] hover:text-[var(--loss)]"
                        >
                          <Trash2 className="w-3 h-3" />
                          <span>Delete</span>
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Inline Report Input */}
                  {reportingId === msg.id && (
                    <div className="pt-1.5 flex flex-wrap items-center gap-1.5">
                      <ShieldAlert className="w-3.5 h-3.5 text-[var(--warn)] shrink-0" />
                      <input
                        type="text"
                        value={reportReason}
                        onChange={(e) => setReportReason(e.target.value)}
                        placeholder="Report reason for admin review..."
                        maxLength={500}
                        className="flex-1 min-w-[180px] px-2 py-1 rounded-[4px] border border-[var(--border)] bg-[var(--bg)] text-xs"
                      />
                      <button
                        type="button"
                        disabled={!reportReason.trim()}
                        onClick={() => handleSubmitReport(msg.id)}
                        className="px-2 py-1 rounded-[4px] bg-[var(--accent)] text-[var(--accent-fg)] text-[11px] font-medium disabled:opacity-50"
                      >
                        Submit
                      </button>
                    </div>
                  )}
                </div>
              );
            })
          )}
          <div ref={feedEndRef} />
        </div>

        {/* Reply / Image Previews */}
        {replyTo && (
          <div className="px-4 py-1.5 border-t border-[var(--border-soft)] bg-[var(--subtle)] flex items-center justify-between text-xs">
            <span className="text-[var(--text-2)] truncate">
              Replying to <strong>@{replyTo.username}</strong>: {replyTo.snippet}
            </span>
            <button
              type="button"
              onClick={() => setReplyTo(null)}
              className="text-[var(--muted)] hover:text-[var(--text)]"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {pendingImage && (
          <div className="px-4 py-2 border-t border-[var(--border-soft)] bg-[var(--subtle)] flex items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2">
              {pendingImage.signed_url && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={pendingImage.signed_url}
                  alt="Pending attachment"
                  className="w-10 h-10 object-cover rounded-[4px] border border-[var(--border)]"
                />
              )}
              <span className="text-[var(--text-2)]">
                Image attached (auto-deletes in 7 days)
              </span>
            </div>
            <button
              type="button"
              onClick={() => setPendingImage(null)}
              className="p-1 rounded-[4px] border border-[var(--border)] bg-[var(--surface)]"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Composer or Mute Banner */}
        {isCurrentlyMuted ? (
          <div className="p-3.5 border-t border-[var(--border)] bg-[var(--loss-bg)] text-[var(--loss)] text-xs flex items-center gap-2">
            <VolumeX className="w-4 h-4 shrink-0" />
            <span>
              You are muted in public chat until{" "}
              <strong className="tabular">
                {formatDhakaDisplay(mutedUntil as string)}
              </strong>
              {muteReason ? ` · Reason: ${muteReason}` : ""}
            </span>
          </div>
        ) : (
          <form
            onSubmit={handleSend}
            className="p-3 border-t border-[var(--border)] bg-[var(--surface)] flex items-end gap-2"
          >
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              onChange={handleImageSelect}
              className="hidden"
            />
            <button
              type="button"
              disabled={uploadingImage}
              onClick={() => fileInputRef.current?.click()}
              title="Attach image (max 5 MB)"
              className="p-2 rounded-[4px] border border-[var(--border)] bg-[var(--subtle)] text-[var(--text-2)] hover:text-[var(--text)] disabled:opacity-50"
            >
              <ImagePlus className="w-4 h-4" />
            </button>
            <textarea
              rows={2}
              value={composerBody}
              onChange={(e) => setComposerBody(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  handleSend();
                }
              }}
              maxLength={1500}
              placeholder="Share process notes, session mindset, or setup lessons (never account balances/lots)..."
              className="flex-1 px-3 py-1.5 rounded-[4px] border border-[var(--border)] bg-[var(--bg)] text-xs text-[var(--text)] resize-none focus:outline-none focus:border-[var(--accent)]"
            />
            <button
              type="submit"
              disabled={
                sending ||
                uploadingImage ||
                (!composerBody.trim() && !pendingImage)
              }
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-[4px] bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-medium disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{sending ? "Sending" : "Send"}</span>
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
