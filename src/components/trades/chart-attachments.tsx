"use client";

import React, { useState } from "react";
import { ExternalLink, Image as ImageIcon, Link2, Trash2, Upload } from "lucide-react";
import { getTradingViewImageUrl } from "@/lib/trades/calculations";
import { TRADINGVIEW_SNAPSHOT_REGEX } from "@/lib/validation/trades";

export interface DraftChartItem {
  localId: string;
  phase: "open" | "close";
  source_type: "tradingview_link" | "storage_image";
  tradingview_url: string | null;
  storage_path: string | null;
  signed_url?: string | null;
  reason: string;
  is_shared?: boolean;
}

export function ChartAttachments({
  phase,
  tradeId,
  items,
  locked,
  onAdd,
  onRemove,
  onUpdateReason,
  onToggleShare,
}: {
  phase: "open" | "close";
  tradeId?: string | null;
  items: DraftChartItem[];
  locked?: boolean;
  onAdd: (item: DraftChartItem) => Promise<void> | void;
  onRemove: (item: DraftChartItem) => Promise<void> | void;
  onUpdateReason?: (item: DraftChartItem, reason: string) => void;
  onToggleShare?: (item: DraftChartItem, share: boolean) => Promise<void> | void;
}) {
  const [tvUrl, setTvUrl] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [brokenPreviewIds, setBrokenPreviewIds] = useState<Record<string, boolean>>({});

  const addTradingView = async () => {
    setError(null);
    const trimmed = tvUrl.trim();
    if (!TRADINGVIEW_SNAPSHOT_REGEX.test(trimmed)) {
      setError("Paste a valid TradingView snapshot URL (https://www.tradingview.com/x/...).");
      return;
    }

    await onAdd({
      localId: crypto.randomUUID(),
      phase,
      source_type: "tradingview_link",
      tradingview_url: trimmed,
      storage_path: null,
      reason: reason.trim(),
    });
    setTvUrl("");
    setReason("");
  };

  const uploadFile = async (file: File) => {
    setError(null);
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("phase", phase);
      if (tradeId) fd.append("tradeId", tradeId);

      const res = await fetch("/api/trades/charts/upload", {
        method: "POST",
        body: fd,
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || "Image upload failed");
        setUploading(false);
        return;
      }

      await onAdd({
        localId: crypto.randomUUID(),
        phase,
        source_type: "storage_image",
        tradingview_url: null,
        storage_path: json.storage_path,
        signed_url: json.signed_url,
        reason: reason.trim(),
      });
      setReason("");
    } catch {
      setError("Upload failed. Check your connection.");
    } finally {
      setUploading(false);
    }
  };

  const handlePaste = async (e: React.ClipboardEvent) => {
    if (locked) return;
    const files = Array.from(e.clipboardData.files);
    const img = files.find((f) => f.type.startsWith("image/"));
    if (img) {
      e.preventDefault();
      await uploadFile(img);
    }
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    if (locked) return;
    const img = Array.from(e.dataTransfer.files).find((f) =>
      f.type.startsWith("image/")
    );
    if (img) {
      await uploadFile(img);
    }
  };

  return (
    <div
      onPaste={handlePaste}
      onDragOver={(e) => {
        e.preventDefault();
        if (!locked) setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={handleDrop}
      className={`border rounded-[6px] p-3 space-y-2.5 text-xs ${
        dragOver
          ? "border-[var(--accent)] bg-[var(--accent-tint)]"
          : "border-[var(--border)] bg-[var(--surface)]"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-medium text-[var(--text)]">
          {phase === "open" ? "Entry Charts (Optional)" : "Exit Charts (Optional)"}
        </span>
        <span className="text-[11px] text-[var(--muted)]">
          Private by default · Anyone holding a link can open it
        </span>
      </div>

      {error && (
        <div className="p-2 rounded-[4px] border border-[var(--warn-border)] bg-[var(--warn-bg)] text-[var(--warn)]">
          {error}
        </div>
      )}

      {!locked && (
        <div className="space-y-2">
          <div className="flex flex-col sm:flex-row gap-2">
            <div className="flex-1 flex items-center gap-1.5 px-2.5 py-1.5 rounded-[4px] border border-[var(--border)] bg-[var(--surface)]">
              <Link2 className="w-3.5 h-3.5 text-[var(--muted)] shrink-0" />
              <input
                type="url"
                value={tvUrl}
                onChange={(e) => setTvUrl(e.target.value)}
                placeholder="Paste TradingView snapshot link (https://www.tradingview.com/x/...)"
                className="w-full bg-transparent text-[var(--text)] focus:outline-none"
              />
            </div>
            <button
              type="button"
              onClick={addTradingView}
              className="px-3 py-1.5 rounded-[4px] bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] font-medium shrink-0"
            >
              Add Link
            </button>
          </div>

          <div className="flex flex-col sm:flex-row gap-2 items-stretch sm:items-center">
            <input
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Optional written reason for this chart"
              className="flex-1 px-2.5 py-1.5 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
            />
            <label className="px-2.5 py-1.5 rounded-[4px] border border-[var(--border)] bg-[var(--subtle)] text-[var(--text-2)] hover:text-[var(--text)] cursor-pointer inline-flex items-center justify-center gap-1.5 shrink-0">
              <Upload className="w-3.5 h-3.5" />
              <span>{uploading ? "Uploading..." : "Upload / Drop / Paste Image"}</span>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                className="hidden"
                disabled={uploading}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) uploadFile(file);
                  e.target.value = "";
                }}
              />
            </label>
          </div>
        </div>
      )}

      {/* Attached Charts List */}
      {items.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
          {items.map((item) => {
            const tvImg =
              item.source_type === "tradingview_link" && item.tradingview_url
                ? getTradingViewImageUrl(item.tradingview_url)
                : null;
            const previewSrc =
              item.source_type === "storage_image" ? item.signed_url : tvImg;
            const previewBroken = brokenPreviewIds[item.localId];

            return (
              <div
                key={item.localId}
                className="border border-[var(--border-soft)] bg-[var(--subtle)] rounded-[4px] p-2 space-y-1.5"
              >
                {previewSrc && !previewBroken ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={previewSrc}
                    alt="Trade chart snapshot"
                    onError={() =>
                      setBrokenPreviewIds((prev) => ({
                        ...prev,
                        [item.localId]: true,
                      }))
                    }
                    className="w-full h-36 object-cover rounded-[3px] border border-[var(--border)] bg-[var(--surface)]"
                  />
                ) : (
                  <div className="w-full h-24 rounded-[3px] border border-[var(--border)] bg-[var(--surface)] flex flex-col items-center justify-center gap-1 text-[var(--muted)] p-2 text-center">
                    <ImageIcon className="w-4 h-4" />
                    <span className="truncate max-w-full">
                      {item.tradingview_url || "Private chart image"}
                    </span>
                  </div>
                )}

                <div className="flex items-center justify-between gap-2">
                  {item.source_type === "tradingview_link" &&
                  item.tradingview_url ? (
                    <a
                      href={item.tradingview_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[var(--accent)] hover:underline inline-flex items-center gap-1 truncate"
                    >
                      <span className="truncate">TradingView Snapshot</span>
                      <ExternalLink className="w-3 h-3 shrink-0" />
                    </a>
                  ) : (
                    <span className="text-[var(--text-2)] truncate">
                      Private Storage Image
                    </span>
                  )}

                  <div className="flex items-center gap-1.5 shrink-0">
                    {onToggleShare && (
                      <button
                        type="button"
                        onClick={() =>
                          onToggleShare(item, !Boolean(item.is_shared))
                        }
                        className={`px-2 py-0.5 rounded-[3px] border text-[11px] font-medium ${
                          item.is_shared
                            ? "border-[var(--accent-border)] bg-[var(--accent-tint)] text-[var(--accent)]"
                            : "border-[var(--border)] bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--text)]"
                        }`}
                      >
                        {item.is_shared ? "Shared" : "Private · Share"}
                      </button>
                    )}

                    {!locked && (
                      <button
                        type="button"
                        onClick={() => onRemove(item)}
                        className="p-1 text-[var(--muted)] hover:text-[var(--text)] shrink-0"
                        title="Remove chart"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {onUpdateReason && !locked ? (
                  <input
                    type="text"
                    value={item.reason}
                    onChange={(e) => onUpdateReason(item, e.target.value)}
                    placeholder="Reason (optional)"
                    className="w-full px-2 py-1 rounded-[3px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] text-[11px]"
                  />
                ) : (
                  item.reason && (
                    <div className="text-[11px] text-[var(--text-2)]">
                      {item.reason}
                    </div>
                  )
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
