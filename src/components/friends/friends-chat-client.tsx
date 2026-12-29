"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  Ban,
  Check,
  Clock,
  ExternalLink,
  EyeOff,
  Flag,
  ImagePlus,
  Info,
  Search,
  Send,
  ShieldAlert,
  UserCheck,
  UserMinus,
  UserPlus,
  X,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { formatDhakaDisplay } from "@/lib/time/dhaka";
import type { Profile } from "@/lib/types/database";

interface FriendOtherUser {
  id: string;
  username: string;
  display_name: string | null;
  appear_offline: boolean;
  last_seen_at: string | null;
}

interface FriendshipItem {
  id: string;
  requester_id: string;
  addressee_id: string;
  status: "pending" | "accepted";
  created_at: string;
  updated_at: string;
  other_user: FriendOtherUser;
}

interface BlockItem {
  id: string;
  blocked_id: string;
  username: string;
  created_at: string;
}

interface TraderSearchItem {
  id: string;
  username: string;
  display_name: string | null;
  registered_date_dhaka: string;
}

interface DirectMessageItem {
  id: string;
  sender_id: string;
  recipient_id: string;
  body: string | null;
  image_storage_path: string | null;
  image_url: string | null;
  read_at: string | null;
  created_at: string;
  expires_at: string;
}

function formatExpiryRemaining(expiresAtIso: string): string {
  const diffMs = new Date(expiresAtIso).getTime() - Date.now();
  if (diffMs <= 0) return "Expiring";
  const hours = Math.floor(diffMs / (1000 * 60 * 60));
  if (hours >= 24) {
    return `${Math.floor(hours / 24)}d left`;
  }
  return `${Math.max(1, hours)}h left`;
}

export function FriendsChatClient({
  profile,
  initialUsernameQuery = "",
  initialFriendId = null,
}: {
  profile: Profile;
  initialUsernameQuery?: string;
  initialFriendId?: string | null;
}) {
  const [friendships, setFriendships] = useState<FriendshipItem[]>([]);
  const [blocks, setBlocks] = useState<BlockItem[]>([]);
  const [unreadBySender, setUnreadBySender] = useState<Record<string, number>>({});
  const [loadingFriends, setLoadingFriends] = useState(true);

  const [appearOffline, setAppearOffline] = useState<boolean>(
    Boolean(profile.appear_offline)
  );
  const [onlineIds, setOnlineIds] = useState<Set<string>>(new Set());

  const [searchQuery, setSearchQuery] = useState(initialUsernameQuery);
  const [searchResults, setSearchResults] = useState<TraderSearchItem[]>([]);
  const [searching, setSearching] = useState(false);

  const [selectedFriendId, setSelectedFriendId] = useState<string | null>(
    initialFriendId
  );
  const [messages, setMessages] = useState<DirectMessageItem[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(false);

  const [composerBody, setComposerBody] = useState("");
  const [pendingImage, setPendingImage] = useState<{
    storage_path: string;
    signed_url: string | null;
  } | null>(null);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [sending, setSending] = useState(false);

  const [reportingMsgId, setReportingMsgId] = useState<string | null>(null);
  const [reportReason, setReportReason] = useState("");
  const [reportSubmitting, setReportSubmitting] = useState(false);
  const [confirmUnfriendId, setConfirmUnfriendId] = useState<string | null>(null);
  const [confirmBlockId, setConfirmBlockId] = useState<string | null>(null);

  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const loadFriends = useCallback(async () => {
    try {
      const res = await fetch("/api/friends", { cache: "no-store" });
      if (!res.ok) return;
      const json = await res.json();
      setFriendships(json.friendships ?? []);
      setBlocks(json.blocks ?? []);
      setUnreadBySender(json.unreadBySender ?? {});
    } catch {
      // Ignore transient refresh failure
    } finally {
      setLoadingFriends(false);
    }
  }, []);

  const loadMessages = useCallback(async (friendId: string) => {
    setLoadingMessages(true);
    try {
      const res = await fetch(
        `/api/chat/direct?friendId=${encodeURIComponent(friendId)}`,
        { cache: "no-store" }
      );
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        setError(json.error ?? "Failed to load conversation.");
        return;
      }
      const json = await res.json();
      setMessages(json.messages ?? []);
      setUnreadBySender((prev) => {
        if (!prev[friendId]) return prev;
        const next = { ...prev };
        delete next[friendId];
        return next;
      });
    } catch {
      setError("Network error while loading conversation.");
    } finally {
      setLoadingMessages(false);
    }
  }, []);

  const runSearch = useCallback(
    async (query: string) => {
      const trimmed = query.trim();
      if (!trimmed) {
        setSearchResults([]);
        return;
      }
      setSearching(true);
      try {
        const res = await fetch(
          `/api/traders?q=${encodeURIComponent(trimmed)}`,
          { cache: "no-store" }
        );
        if (res.ok) {
          const json = await res.json();
          const list = (json.traders ?? []) as TraderSearchItem[];
          setSearchResults(list.filter((t) => t.id !== profile.id));
        }
      } finally {
        setSearching(false);
      }
    },
    [profile.id]
  );

  // Initial load + optional pre-filled username search
  useEffect(() => {
    loadFriends();
    if (initialUsernameQuery.trim()) {
      runSearch(initialUsernameQuery);
    }
  }, [loadFriends, initialUsernameQuery, runSearch]);

  // Select friend when selectedFriendId changes
  useEffect(() => {
    if (!selectedFriendId) {
      setMessages([]);
      return;
    }
    loadMessages(selectedFriendId);
  }, [selectedFriendId, loadMessages]);

  // Scroll to bottom when new messages arrive
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  // Auto-select friend matching initialUsernameQuery once friendships load
  useEffect(() => {
    if (selectedFriendId || !initialUsernameQuery.trim()) return;
    const match = friendships.find(
      (f) =>
        f.status === "accepted" &&
        f.other_user.username.toLowerCase() ===
          initialUsernameQuery.trim().toLowerCase()
    );
    if (match) {
      setSelectedFriendId(match.other_user.id);
    }
  }, [friendships, initialUsernameQuery, selectedFriendId]);

  // Realtime Presence & Direct Message / Friendship listeners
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

    const dbChannel = supabase
      .channel(`friends-chat-${profile.id}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "friendships" },
        () => {
          loadFriends();
        }
      )
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "direct_messages" },
        (payload) => {
          const row = payload.new as {
            sender_id?: string;
            recipient_id?: string;
          };
          const involvesSelected =
            selectedFriendId &&
            ((row.sender_id === selectedFriendId &&
              row.recipient_id === profile.id) ||
              (row.sender_id === profile.id &&
                row.recipient_id === selectedFriendId));
          if (involvesSelected && selectedFriendId) {
            loadMessages(selectedFriendId);
          } else if (row.recipient_id === profile.id) {
            loadFriends();
          }
        }
      )
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "direct_messages" },
        (payload) => {
          const row = payload.new as {
            id?: string;
            sender_id?: string;
            recipient_id?: string;
            read_at?: string | null;
          };
          if (
            selectedFriendId &&
            row.sender_id === profile.id &&
            row.recipient_id === selectedFriendId &&
            row.id
          ) {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === row.id ? { ...m, read_at: row.read_at ?? null } : m
              )
            );
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(presenceChannel);
      supabase.removeChannel(dbChannel);
    };
  }, [profile.id, profile.username, appearOffline, selectedFriendId, loadFriends, loadMessages]);

  // Periodic presence timestamp heartbeat when visible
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

  const acceptedFriends = useMemo(
    () => friendships.filter((f) => f.status === "accepted"),
    [friendships]
  );

  const incomingRequests = useMemo(
    () =>
      friendships.filter(
        (f) => f.status === "pending" && f.addressee_id === profile.id
      ),
    [friendships, profile.id]
  );

  const outgoingRequests = useMemo(
    () =>
      friendships.filter(
        (f) => f.status === "pending" && f.requester_id === profile.id
      ),
    [friendships, profile.id]
  );

  const blockedUserIds = useMemo(
    () => new Set(blocks.map((b) => b.blocked_id)),
    [blocks]
  );

  const friendshipByOtherId = useMemo(() => {
    const map = new Map<string, FriendshipItem>();
    for (const f of friendships) {
      map.set(f.other_user.id, f);
    }
    return map;
  }, [friendships]);

  const activeFriendship = useMemo(
    () =>
      acceptedFriends.find((f) => f.other_user.id === selectedFriendId) ?? null,
    [acceptedFriends, selectedFriendId]
  );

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
      setError("Failed to update online visibility.");
    } else {
      setStatusMessage(
        next ? "You now appear offline to friends." : "Active status visible to friends."
      );
    }
  };

  const handleFriendAction = async (
    payload:
      | { action: "send_request" | "block" | "unblock"; target_user_id: string }
      | {
          action: "accept" | "decline" | "cancel" | "unfriend";
          friendship_id: string;
        },
    successText: string
  ) => {
    setError(null);
    setStatusMessage(null);
    const res = await fetch("/api/friends", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(json.error ?? "Action failed.");
      return;
    }

    setConfirmUnfriendId(null);
    setConfirmBlockId(null);

    if (
      payload.action === "block" &&
      selectedFriendId === payload.target_user_id
    ) {
      setSelectedFriendId(null);
    }
    if (
      payload.action === "unfriend" &&
      activeFriendship?.id === payload.friendship_id
    ) {
      setSelectedFriendId(null);
    }

    setStatusMessage(successText);
    await loadFriends();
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

  const handleSendMessage = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!selectedFriendId || sending) return;
    const trimmed = composerBody.trim();
    if (!trimmed && !pendingImage) return;

    setSending(true);
    setError(null);
    try {
      const res = await fetch("/api/chat/direct", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          recipient_id: selectedFriendId,
          body: trimmed || null,
          image_storage_path: pendingImage?.storage_path ?? null,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error ?? "Failed to send message.");
        return;
      }
      setComposerBody("");
      setPendingImage(null);
      setMessages((prev) => [...prev, json.message as DirectMessageItem]);
    } catch {
      setError("Network error sending message.");
    } finally {
      setSending(false);
    }
  };

  const handleSubmitReport = async (messageId: string) => {
    const trimmed = reportReason.trim();
    if (!trimmed || reportSubmitting) return;
    setReportSubmitting(true);
    setError(null);
    try {
      const res = await fetch("/api/chat/report", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chat_type: "direct",
          message_id: messageId,
          reason: trimmed,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error ?? "Failed to submit report.");
        return;
      }
      setReportingMsgId(null);
      setReportReason("");
      setStatusMessage("Message reported to admin moderation queue.");
    } finally {
      setReportSubmitting(false);
    }
  };

  const isFriendActive = (user: FriendOtherUser) =>
    !user.appear_offline && onlineIds.has(user.id);

  return (
    <div className="space-y-4">
      {/* Header + Appear Offline Toggle */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-base font-semibold text-[var(--text)]">
            Friends &amp; 1-on-1 Chat
          </h1>
          <p className="text-xs text-[var(--muted)] mt-0.5">
            Find traders by username, manage friend requests, and message accepted friends.
          </p>
        </div>

        <button
          type="button"
          onClick={toggleAppearOffline}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[4px] border text-xs font-medium transition-colors ${
            appearOffline
              ? "border-[var(--accent-border)] bg-[var(--accent-tint)] text-[var(--accent)]"
              : "border-[var(--border)] bg-[var(--surface)] text-[var(--text-2)] hover:bg-[var(--subtle)]"
          }`}
        >
          <EyeOff className="w-3.5 h-3.5" />
          <span>{appearOffline ? "Appearing Offline" : "Appear Offline"}</span>
        </button>
      </div>

      {/* Explicit Retention & Moderation Notice */}
      <div className="border border-[var(--border)] bg-[var(--surface)] rounded-[6px] p-3 text-xs text-[var(--text-2)] flex items-start gap-2">
        <Info className="w-4 h-4 text-[var(--accent)] shrink-0 mt-0.5" />
        <div className="space-y-0.5">
          <p className="font-medium text-[var(--text)]">
            Admin can inspect reported or flagged conversations — chats are not end-to-end encrypted.
          </p>
          <p className="text-[var(--muted)]">
            All direct messages and uploaded chat images permanently auto-delete after 7 days (live database rows and storage files deleted on schedule; snapshot backups follow your Supabase project plan retention).
          </p>
        </div>
      </div>

      {error && (
        <div className="p-2.5 rounded-[4px] border border-[var(--loss-border)] bg-[var(--loss-bg)] text-[var(--loss)] text-xs flex items-center justify-between gap-2">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            className="text-[var(--loss)] hover:opacity-80"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {statusMessage && (
        <div className="p-2.5 rounded-[4px] border border-[var(--accent-border)] bg-[var(--accent-tint)] text-[var(--accent)] text-xs flex items-center justify-between gap-2">
          <span>{statusMessage}</span>
          <button
            type="button"
            onClick={() => setStatusMessage(null)}
            className="hover:opacity-80"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left Sidebar: Search, Requests, Friends, Blocks */}
        <div className="lg:col-span-4 space-y-4">
          {/* Username Search */}
          <div className="border border-[var(--border)] bg-[var(--surface)] rounded-[6px] p-3 space-y-2.5">
            <h2 className="text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">
              Find Traders
            </h2>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                runSearch(searchQuery);
              }}
              className="flex gap-1.5"
            >
              <div className="relative flex-1">
                <Search className="w-3.5 h-3.5 text-[var(--muted)] absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search by username..."
                  className="w-full pl-8 pr-2.5 py-1.5 rounded-[4px] border border-[var(--border)] bg-[var(--bg)] text-xs text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
                />
              </div>
              <button
                type="submit"
                disabled={searching}
                className="px-2.5 py-1.5 rounded-[4px] bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-medium disabled:opacity-60"
              >
                {searching ? "..." : "Search"}
              </button>
            </form>

            {searchResults.length > 0 && (
              <div className="divide-y divide-[var(--border-soft)] border-t border-[var(--border-soft)] pt-1">
                {searchResults.map((trader) => {
                  const existing = friendshipByOtherId.get(trader.id);
                  const blocked = blockedUserIds.has(trader.id);

                  return (
                    <div
                      key={trader.id}
                      className="py-2 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <Link
                          href={`/traders/${trader.username}`}
                          className="font-medium text-[var(--text)] hover:text-[var(--accent)] truncate block"
                        >
                          @{trader.username}
                        </Link>
                        {trader.display_name && (
                          <div className="text-[11px] text-[var(--muted)] truncate">
                            {trader.display_name}
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        {blocked ? (
                          <span className="px-1.5 py-0.5 rounded-[3px] border border-[var(--border)] bg-[var(--subtle)] text-[11px] text-[var(--muted)]">
                            Blocked
                          </span>
                        ) : existing?.status === "accepted" ? (
                          <button
                            type="button"
                            onClick={() => setSelectedFriendId(trader.id)}
                            className="px-2 py-1 rounded-[4px] border border-[var(--accent-border)] bg-[var(--accent-tint)] text-[var(--accent)] text-[11px] font-medium"
                          >
                            Chat
                          </button>
                        ) : existing?.status === "pending" ? (
                          <span className="px-2 py-1 rounded-[4px] border border-[var(--border)] bg-[var(--subtle)] text-[11px] text-[var(--muted)]">
                            {existing.requester_id === profile.id
                              ? "Requested"
                              : "Incoming"}
                          </span>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                handleFriendAction(
                                  {
                                    action: "send_request",
                                    target_user_id: trader.id,
                                  },
                                  `Friend request sent to @${trader.username}.`
                                )
                              }
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-[4px] border border-[var(--border)] bg-[var(--subtle)] hover:border-[var(--accent)] text-[11px] font-medium text-[var(--text)]"
                            >
                              <UserPlus className="w-3 h-3" />
                              <span>Add</span>
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                handleFriendAction(
                                  { action: "block", target_user_id: trader.id },
                                  `Blocked @${trader.username}.`
                                )
                              }
                              title="Block trader"
                              className="p-1 rounded-[4px] border border-[var(--border)] text-[var(--muted)] hover:text-[var(--loss)]"
                            >
                              <Ban className="w-3 h-3" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Pending Requests */}
          {(incomingRequests.length > 0 || outgoingRequests.length > 0) && (
            <div className="border border-[var(--border)] bg-[var(--surface)] rounded-[6px] p-3 space-y-2.5">
              <h2 className="text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">
                Friend Requests ({incomingRequests.length + outgoingRequests.length})
              </h2>

              {incomingRequests.map((req) => (
                <div
                  key={req.id}
                  className="p-2 rounded-[4px] border border-[var(--border-soft)] bg-[var(--subtle)] flex items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <Link
                      href={`/traders/${req.other_user.username}`}
                      className="font-medium text-[var(--text)] hover:text-[var(--accent)] truncate block"
                    >
                      @{req.other_user.username}
                    </Link>
                    <span className="text-[11px] text-[var(--muted)]">
                      Incoming request
                    </span>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        handleFriendAction(
                          { action: "accept", friendship_id: req.id },
                          `You are now friends with @${req.other_user.username}.`
                        )
                      }
                      className="p-1.5 rounded-[4px] bg-[var(--accent)] text-[var(--accent-fg)]"
                      title="Accept"
                    >
                      <Check className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        handleFriendAction(
                          { action: "decline", friendship_id: req.id },
                          `Declined @${req.other_user.username}.`
                        )
                      }
                      className="p-1.5 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text-2)]"
                      title="Decline"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        handleFriendAction(
                          {
                            action: "block",
                            target_user_id: req.other_user.id,
                          },
                          `Blocked @${req.other_user.username}.`
                        )
                      }
                      className="p-1.5 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--loss)]"
                      title="Block"
                    >
                      <Ban className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}

              {outgoingRequests.map((req) => (
                <div
                  key={req.id}
                  className="p-2 rounded-[4px] border border-[var(--border-soft)] bg-[var(--subtle)] flex items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <Link
                      href={`/traders/${req.other_user.username}`}
                      className="font-medium text-[var(--text)] hover:text-[var(--accent)] truncate block"
                    >
                      @{req.other_user.username}
                    </Link>
                    <span className="text-[11px] text-[var(--muted)]">
                      Pending acceptance
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      handleFriendAction(
                        { action: "cancel", friendship_id: req.id },
                        `Cancelled request to @${req.other_user.username}.`
                      )
                    }
                    className="px-2 py-1 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] text-[11px] text-[var(--text-2)]"
                  >
                    Cancel
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* Accepted Friends */}
          <div className="border border-[var(--border)] bg-[var(--surface)] rounded-[6px] overflow-hidden">
            <div className="px-3 py-2 border-b border-[var(--border-soft)] bg-[var(--subtle)] flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">
                Friends ({acceptedFriends.length})
              </span>
              <span className="text-[11px] text-[var(--muted)]">
                Only friends can DM
              </span>
            </div>

            {loadingFriends ? (
              <div className="p-4 text-xs text-[var(--muted)]">
                Loading friends...
              </div>
            ) : acceptedFriends.length === 0 ? (
              <div className="p-4 text-xs text-[var(--muted)]">
                No accepted friends yet. Search by username above to send a request.
              </div>
            ) : (
              <div className="divide-y divide-[var(--border-soft)]">
                {acceptedFriends.map((f) => {
                  const active = isFriendActive(f.other_user);
                  const unread = unreadBySender[f.other_user.id] ?? 0;
                  const selected = selectedFriendId === f.other_user.id;

                  return (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setSelectedFriendId(f.other_user.id)}
                      className={`w-full text-left px-3 py-2.5 flex items-center justify-between gap-2 transition-colors ${
                        selected
                          ? "bg-[var(--accent-tint)]"
                          : "hover:bg-[var(--subtle)]"
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`w-2 h-2 rounded-full shrink-0 ${
                              active
                                ? "bg-[var(--accent)]"
                                : "bg-[var(--border)]"
                            }`}
                          />
                          <span className="text-xs font-medium text-[var(--text)] truncate">
                            @{f.other_user.username}
                          </span>
                        </div>
                        <div className="text-[11px] text-[var(--muted)] pl-3.5 truncate">
                          {active
                            ? "Active now"
                            : f.other_user.appear_offline
                            ? "Offline"
                            : f.other_user.last_seen_at
                            ? `Last seen ${formatDhakaDisplay(f.other_user.last_seen_at)}`
                            : "Offline"}
                        </div>
                      </div>

                      {unread > 0 && (
                        <span className="px-1.5 py-0.5 rounded-[3px] bg-[var(--accent)] text-[var(--accent-fg)] text-[10px] font-semibold tabular">
                          {unread}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Blocked List */}
          {blocks.length > 0 && (
            <div className="border border-[var(--border)] bg-[var(--surface)] rounded-[6px] p-3 space-y-2">
              <h2 className="text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">
                Blocked Users ({blocks.length})
              </h2>
              <div className="space-y-1.5">
                {blocks.map((b) => (
                  <div
                    key={b.id}
                    className="flex items-center justify-between text-xs py-1"
                  >
                    <span className="text-[var(--text-2)]">@{b.username}</span>
                    <button
                      type="button"
                      onClick={() =>
                        handleFriendAction(
                          { action: "unblock", target_user_id: b.blocked_id },
                          `Unblocked @${b.username}.`
                        )
                      }
                      className="px-2 py-0.5 rounded-[4px] border border-[var(--border)] text-[11px] text-[var(--text-2)] hover:bg-[var(--subtle)]"
                    >
                      Unblock
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Right Column: Active Conversation */}
        <div className="lg:col-span-8 border border-[var(--border)] bg-[var(--surface)] rounded-[6px] flex flex-col min-h-[520px] max-h-[75vh] overflow-hidden">
          {!activeFriendship ? (
            <div className="flex-1 flex flex-col items-center justify-center p-6 text-center space-y-2">
              <UserCheck className="w-6 h-6 text-[var(--muted)]" />
              <div className="text-sm font-medium text-[var(--text)]">
                Select a friend to open 1-on-1 chat
              </div>
              <p className="text-xs text-[var(--muted)] max-w-sm">
                Accepted friends appear on the left with live status and unread counts. Friendship never grants access to masked trade money fields or private daily feedback.
              </p>
            </div>
          ) : (
            <>
              {/* Thread Header */}
              <div className="px-4 py-3 border-b border-[var(--border)] bg-[var(--subtle)] flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-[var(--text)]">
                      @{activeFriendship.other_user.username}
                    </span>
                    <span
                      className={`px-1.5 py-0.5 rounded-[3px] text-[10px] font-medium border ${
                        isFriendActive(activeFriendship.other_user)
                          ? "border-[var(--accent-border)] bg-[var(--accent-tint)] text-[var(--accent)]"
                          : "border-[var(--border)] bg-[var(--surface)] text-[var(--muted)]"
                      }`}
                    >
                      {isFriendActive(activeFriendship.other_user)
                        ? "Active now"
                        : activeFriendship.other_user.appear_offline
                        ? "Offline"
                        : activeFriendship.other_user.last_seen_at
                        ? `Last seen ${formatDhakaDisplay(activeFriendship.other_user.last_seen_at)}`
                        : "Offline"}
                    </span>
                  </div>
                  <div className="text-[11px] text-[var(--muted)] mt-0.5 inline-flex items-center gap-1">
                    <Clock className="w-3 h-3" />
                    <span>7-day auto-delete · Admin can read messages (not E2E encrypted)</span>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 text-xs">
                  <Link
                    href={`/traders/${activeFriendship.other_user.username}`}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text-2)] hover:text-[var(--text)]"
                  >
                    <span>Profile</span>
                    <ExternalLink className="w-3 h-3" />
                  </Link>

                  {confirmUnfriendId === activeFriendship.id ? (
                    <button
                      type="button"
                      onClick={() =>
                        handleFriendAction(
                          { action: "unfriend", friendship_id: activeFriendship.id },
                          `Removed @${activeFriendship.other_user.username} from friends.`
                        )
                      }
                      className="px-2.5 py-1 rounded-[4px] bg-[var(--loss)] text-white text-xs font-medium"
                    >
                      Confirm Unfriend
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmUnfriendId(activeFriendship.id);
                        setConfirmBlockId(null);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text-2)] hover:text-[var(--text)]"
                    >
                      <UserMinus className="w-3 h-3" />
                      <span>Unfriend</span>
                    </button>
                  )}

                  {confirmBlockId === activeFriendship.other_user.id ? (
                    <button
                      type="button"
                      onClick={() =>
                        handleFriendAction(
                          {
                            action: "block",
                            target_user_id: activeFriendship.other_user.id,
                          },
                          `Blocked @${activeFriendship.other_user.username}.`
                        )
                      }
                      className="px-2.5 py-1 rounded-[4px] bg-[var(--loss)] text-white text-xs font-medium"
                    >
                      Confirm Block
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmBlockId(activeFriendship.other_user.id);
                        setConfirmUnfriendId(null);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text-2)] hover:text-[var(--loss)]"
                    >
                      <Ban className="w-3 h-3" />
                      <span>Block</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Message Feed */}
              <div className="flex-1 overflow-y-auto p-4 space-y-3">
                {loadingMessages ? (
                  <div className="text-xs text-[var(--muted)]">
                    Loading messages...
                  </div>
                ) : messages.length === 0 ? (
                  <div className="text-xs text-[var(--muted)] py-8 text-center">
                    No active messages in the last 7 days. Send a message below to start chatting.
                  </div>
                ) : (
                  messages.map((msg) => {
                    const isMine = msg.sender_id === profile.id;
                    return (
                      <div
                        key={msg.id}
                        className={`flex flex-col ${
                          isMine ? "items-end" : "items-start"
                        }`}
                      >
                        <div
                          className={`max-w-[82%] rounded-[6px] border px-3 py-2 text-xs space-y-1.5 ${
                            isMine
                              ? "border-[var(--accent-border)] bg-[var(--accent-tint)] text-[var(--text)]"
                              : "border-[var(--border)] bg-[var(--subtle)] text-[var(--text)]"
                          }`}
                        >
                          {msg.body && (
                            <p className="whitespace-pre-wrap break-words leading-relaxed">
                              {msg.body}
                            </p>
                          )}

                          {msg.image_url && (
                            <a
                              href={msg.image_url}
                              target="_blank"
                              rel="noreferrer"
                              className="block rounded-[4px] overflow-hidden border border-[var(--border)]"
                            >
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img
                                src={msg.image_url}
                                alt="Chat attachment"
                                className="max-h-56 w-auto object-contain bg-[var(--surface)]"
                              />
                            </a>
                          )}

                          <div className="flex items-center justify-between gap-3 text-[10px] text-[var(--muted)] tabular pt-0.5">
                            <span>
                              {formatDhakaDisplay(msg.created_at)} ·{" "}
                              {formatExpiryRemaining(msg.expires_at)}
                              {isMine && msg.read_at ? " · Read" : ""}
                            </span>

                            {!isMine && (
                              <button
                                type="button"
                                onClick={() => {
                                  setReportingMsgId(
                                    reportingMsgId === msg.id ? null : msg.id
                                  );
                                  setReportReason("");
                                }}
                                className="inline-flex items-center gap-0.5 text-[var(--muted)] hover:text-[var(--loss)]"
                                title="Report message to admin"
                              >
                                <Flag className="w-2.5 h-2.5" />
                                <span>Report</span>
                              </button>
                            )}
                          </div>
                        </div>

                        {reportingMsgId === msg.id && (
                          <div className="mt-1.5 p-2 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] flex flex-wrap items-center gap-1.5 max-w-[82%] text-xs">
                            <ShieldAlert className="w-3.5 h-3.5 text-[var(--warn)] shrink-0" />
                            <input
                              type="text"
                              value={reportReason}
                              onChange={(e) => setReportReason(e.target.value)}
                              placeholder="Reason for admin moderation..."
                              maxLength={500}
                              className="flex-1 min-w-[180px] px-2 py-1 rounded-[4px] border border-[var(--border)] bg-[var(--bg)] text-xs"
                            />
                            <button
                              type="button"
                              disabled={reportSubmitting || !reportReason.trim()}
                              onClick={() => handleSubmitReport(msg.id)}
                              className="px-2 py-1 rounded-[4px] bg-[var(--accent)] text-[var(--accent-fg)] text-[11px] font-medium disabled:opacity-60"
                            >
                              {reportSubmitting ? "..." : "Submit"}
                            </button>
                            <button
                              type="button"
                              onClick={() => setReportingMsgId(null)}
                              className="px-2 py-1 rounded-[4px] border border-[var(--border)] text-[11px]"
                            >
                              Cancel
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
                <div ref={messagesEndRef} />
              </div>

              {/* Pending Uploaded Image Preview */}
              {pendingImage && (
                <div className="px-4 py-2 border-t border-[var(--border-soft)] bg-[var(--subtle)] flex items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2">
                    {pendingImage.signed_url && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={pendingImage.signed_url}
                        alt="Pending upload"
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
                    className="p-1 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--text)]"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {/* Message Composer */}
              <form
                onSubmit={handleSendMessage}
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
                      handleSendMessage();
                    }
                  }}
                  maxLength={2000}
                  placeholder={`Message @${activeFriendship.other_user.username}...`}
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
            </>
          )}
        </div>
      </div>
    </div>
  );
}
