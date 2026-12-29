"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertCircle, CheckCircle2, ShieldAlert } from "lucide-react";

export function SignupForm() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [username, setUsername] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState("");
  const [adminNoticeAccepted, setAdminNoticeAccepted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [needsConfirmation, setNeedsConfirmation] = useState(false);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/auth/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email,
          username,
          displayName,
          password,
          adminNoticeAccepted,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || "Sign up failed");
        setLoading(false);
        return;
      }

      if (json.needsEmailConfirmation) {
        setNeedsConfirmation(true);
        setLoading(false);
        return;
      }

      router.push("/");
      router.refresh();
    } catch {
      setError("Network error. Please try again.");
      setLoading(false);
    }
  };

  if (needsConfirmation) {
    return (
      <div className="space-y-3 text-xs">
        <div className="p-3 rounded-[4px] border border-[var(--accent-border)] bg-[var(--accent-tint)] text-[var(--text)] flex items-start gap-2">
          <CheckCircle2 className="w-4 h-4 text-[var(--accent)] shrink-0 mt-0.5" />
          <div>
            <div className="font-semibold">Check your email to confirm</div>
            <p className="text-[var(--text-2)] mt-1">
              We sent a verification link to <span className="font-medium">{email}</span>. After confirming, sign in to access your journal.
            </p>
          </div>
        </div>
        <Link
          href="/login"
          className="block w-full text-center py-2 px-3 rounded-[4px] bg-[var(--accent)] text-[var(--accent-fg)] font-medium"
        >
          Go to Sign in
        </Link>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-3.5">
      {error && (
        <div className="p-3 rounded-[4px] border border-[var(--warn-border)] bg-[var(--warn-bg)] text-[var(--warn)] text-xs flex items-start gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      <div className="space-y-1">
        <label htmlFor="username" className="block text-xs font-medium text-[var(--text-2)]">
          Username
        </label>
        <input
          id="username"
          type="text"
          required
          pattern="[a-zA-Z0-9_]{3,24}"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          className="w-full px-3 py-2 text-xs rounded-[4px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
          placeholder="trader_handle"
        />
        <p className="text-[11px] text-[var(--muted)]">
          3–24 characters: letters, numbers, or underscores.
        </p>
      </div>

      <div className="space-y-1">
        <label htmlFor="displayName" className="block text-xs font-medium text-[var(--text-2)]">
          Display name (optional)
        </label>
        <input
          id="displayName"
          type="text"
          maxLength={40}
          value={displayName}
          onChange={(e) => setDisplayName(e.target.value)}
          className="w-full px-3 py-2 text-xs rounded-[4px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
          placeholder="How your name appears"
        />
      </div>

      <div className="space-y-1">
        <label htmlFor="email" className="block text-xs font-medium text-[var(--text-2)]">
          Email
        </label>
        <input
          id="email"
          type="email"
          required
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="w-full px-3 py-2 text-xs rounded-[4px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
          placeholder="you@example.com"
        />
      </div>

      <div className="space-y-1">
        <label htmlFor="password" className="block text-xs font-medium text-[var(--text-2)]">
          Password
        </label>
        <input
          id="password"
          type="password"
          required
          minLength={8}
          autoComplete="new-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="w-full px-3 py-2 text-xs rounded-[4px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
          placeholder="At least 8 characters"
        />
      </div>

      <div className="p-3 rounded-[4px] border border-[var(--border)] bg-[var(--subtle)] space-y-2 text-xs">
        <div className="flex items-start gap-2 text-[var(--text)] font-medium">
          <ShieldAlert className="w-4 h-4 text-[var(--warn)] shrink-0 mt-0.5" />
          <span>Data &amp; Chat Transparency Notice</span>
        </div>
        <p className="text-[var(--text-2)] leading-relaxed">
          All business rules use Bangladesh Standard Time (Asia/Dhaka, UTC+6). Other traders only see masked public stats, but the system administrator can view all your data, screenshots, feedback, and chats.
        </p>
        <label className="flex items-start gap-2 cursor-pointer pt-1">
          <input
            type="checkbox"
            checked={adminNoticeAccepted}
            onChange={(e) => setAdminNoticeAccepted(e.target.checked)}
            className="mt-0.5 accent-[var(--accent)]"
            required
          />
          <span className="text-[var(--text)]">
            I understand that the admin can see all my data and chats.
          </span>
        </label>
      </div>

      <button
        type="submit"
        disabled={loading}
        className="w-full py-2 px-3 rounded-[4px] bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-xs font-medium disabled:opacity-60"
      >
        {loading ? "Creating account..." : "Create account"}
      </button>

      <p className="text-xs text-center text-[var(--muted)]">
        Already registered?{" "}
        <Link href="/login" className="text-[var(--accent)] hover:underline font-medium">
          Sign in
        </Link>
      </p>
    </form>
  );
}
