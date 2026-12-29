"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Trash2 } from "lucide-react";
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
  username: string;
  body: string | null;
  image_url: string | null;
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

export function AdminModerationClient() {
  const [directMessages, setDirectMessages] = useState<DirectMsgMod[]>([]);
  const [publicMessages, setPublicMessages] = useState<PublicMsgMod[]>([]);
  const [reports, setReports] = useState<ReportMod[]>([]);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    const res = await fetch("/api/admin/moderation");
    if (res.ok) {
      const json = await res.json();
      setDirectMessages(json.directMessages ?? []);
      setPublicMessages(json.publicMessages ?? []);
      setReports(json.reports ?? []);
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
    const res = await fetch("/api/admin/records", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ table, record_id: recordId, reason: reason.trim() }),
    });
    if (res.ok) {
      await load();
    }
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

      {loading ? (
        <div className="text-xs text-[var(--muted)]">Loading moderation feed...</div>
      ) : (
        <div className="space-y-4 text-xs">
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
                      <div className="font-medium">
                        @{m.username}{" "}
                        <span className="text-[11px] text-[var(--muted)] tabular">
                          {formatDhakaDisplay(m.created_at)}
                        </span>
                      </div>
                      {m.body && <div className="text-[var(--text-2)]">{m.body}</div>}
                    </div>
                    <button
                      type="button"
                      onClick={() => deleteMessage("public_messages", m.id)}
                      className="p-1 text-[var(--muted)] hover:text-[var(--text)]"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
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
