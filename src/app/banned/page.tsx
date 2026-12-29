import Link from "next/link";
import { Ban } from "lucide-react";

export default function BannedPage() {
  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-[var(--bg)] text-[var(--text)]">
      <div className="w-full max-w-md border border-[var(--border)] bg-[var(--surface)] rounded-[6px] p-5 space-y-3">
        <div className="flex items-center gap-2 text-[var(--warn)]">
          <Ban className="w-5 h-5" />
          <h1 className="text-base font-semibold text-[var(--text)]">
            Account Suspended
          </h1>
        </div>
        <p className="text-xs text-[var(--text-2)] leading-relaxed">
          Your account has been banned by an administrator. Your trading records are preserved, and your active session has been signed out.
        </p>
        <Link
          href="/login"
          className="inline-block px-3 py-1.5 rounded-[4px] border border-[var(--border)] bg-[var(--subtle)] text-xs font-medium text-[var(--text)]"
        >
          Back to Sign in
        </Link>
      </div>
    </div>
  );
}
