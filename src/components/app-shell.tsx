"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Home,
  ListOrdered,
  CheckSquare,
  Wallet,
  Settings,
  LogOut,
  Sun,
  Moon,
  Monitor,
  Shield,
  Plus,
} from "lucide-react";
import { useTheme } from "@/components/theme-provider";
import { formatDhakaDisplay } from "@/lib/time/dhaka";
import type { Profile, ThemePreference } from "@/lib/types/database";

const SIDEBAR_ITEMS = [
  { href: "/", label: "Home", icon: Home },
  { href: "/trades", label: "Trades", icon: ListOrdered },
  { href: "/strategies", label: "Strategies", icon: CheckSquare },
  { href: "/accounts", label: "Accounts", icon: Wallet },
  { href: "/settings", label: "Settings", icon: Settings },
];

export function AppShell({
  profile,
  children,
}: {
  profile: Profile;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const { preference, setPreference } = useTheme();
  const [clock, setClock] = useState<string>("");
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    const updateClock = () => setClock(formatDhakaDisplay(new Date()));
    updateClock();
    const timer = setInterval(updateClock, 1000);
    return () => clearInterval(timer);
  }, []);

  const handleSignOut = async () => {
    setSigningOut(true);
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  };

  const nextTheme = (): ThemePreference => {
    if (preference === "light") return "dark";
    if (preference === "dark") return "system";
    return "light";
  };

  const ThemeIcon =
    preference === "light" ? Sun : preference === "dark" ? Moon : Monitor;

  const isActive = (href: string) =>
    href === "/" ? pathname === "/" : pathname.startsWith(href) && pathname !== "/trades/new";

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-[var(--bg)] text-[var(--text)]">
      {/* Desktop Left Sidebar */}
      <aside className="hidden md:flex md:w-56 md:shrink-0 md:flex-col md:justify-between border-r border-[var(--border)] bg-[var(--surface)] p-3">
        <div className="space-y-4">
          <div className="px-2 py-1.5 border-b border-[var(--border-soft)] flex items-center justify-between">
            <Link
              href="/"
              className="text-sm font-semibold tracking-tight text-[var(--text)]"
            >
              LEDGER<span className="text-[var(--accent)]">.R</span>
            </Link>
            <span className="text-[11px] tabular text-[var(--muted)]">
              UTC+6
            </span>
          </div>

          <nav className="space-y-1">
            {SIDEBAR_ITEMS.map(({ href, label, icon: Icon }) => {
              const active = isActive(href);
              return (
                <Link
                  key={href}
                  href={href}
                  className={`flex items-center gap-2.5 px-2.5 py-2 rounded-[4px] text-xs font-medium transition-colors ${
                    active
                      ? "bg-[var(--accent-tint)] text-[var(--accent)] border border-[var(--accent-border)]"
                      : "text-[var(--text-2)] hover:bg-[var(--subtle)] border border-transparent"
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{label}</span>
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="space-y-2 pt-3 border-t border-[var(--border-soft)] text-xs">
          <div className="px-2 py-1.5 rounded-[4px] bg-[var(--subtle)] flex items-center justify-between">
            <div className="min-w-0">
              <div className="font-medium text-[var(--text)] truncate">
                @{profile.username}
              </div>
              <div className="text-[11px] text-[var(--muted)] flex items-center gap-1">
                {profile.role === "admin" && (
                  <Shield className="w-3 h-3 text-[var(--accent)]" />
                )}
                <span>{profile.role === "admin" ? "Admin" : "Trader"}</span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setPreference(nextTheme())}
              title={`Theme: ${preference} (click to switch)`}
              className="p-1.5 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text-2)] hover:text-[var(--text)]"
            >
              <ThemeIcon className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={handleSignOut}
            disabled={signingOut}
            className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-[4px] text-[var(--text-2)] hover:bg-[var(--subtle)] border border-transparent text-xs"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>{signingOut ? "Signing out..." : "Sign out"}</span>
          </button>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 min-w-0 flex flex-col pb-16 md:pb-0">
        {/* Top Bar */}
        <header className="border-b border-[var(--border)] bg-[var(--surface)] px-4 py-2.5 flex items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-3 min-w-0">
            <Link
              href="/"
              className="md:hidden text-sm font-semibold tracking-tight text-[var(--text)]"
            >
              LEDGER<span className="text-[var(--accent)]">.R</span>
            </Link>
            <span className="tabular text-[var(--muted)] truncate">
              {clock || "Asia/Dhaka (UTC+6)"}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <Link
              href="/settings"
              className="md:hidden p-1.5 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text-2)]"
              aria-label="Settings"
            >
              <Settings className="w-3.5 h-3.5" />
            </Link>
            <button
              type="button"
              onClick={() => setPreference(nextTheme())}
              className="md:hidden px-2 py-1 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text-2)] inline-flex items-center gap-1"
            >
              <ThemeIcon className="w-3.5 h-3.5" />
            </button>
            <Link
              href="/trades/new"
              className="px-3 py-1.5 rounded-[4px] bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] font-medium inline-flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Trade</span>
            </Link>
          </div>
        </header>

        <main className="flex-1 p-4 md:p-5 max-w-6xl w-full mx-auto">
          {children}
        </main>
      </div>

      {/* Phone Bottom Navigation (One-hand central Add Trade button) */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 border-t border-[var(--border)] bg-[var(--surface)] grid grid-cols-5 items-center h-14 text-[11px] z-30">
        <Link
          href="/"
          className={`flex flex-col items-center justify-center gap-0.5 ${
            isActive("/") ? "text-[var(--accent)] font-medium" : "text-[var(--muted)]"
          }`}
        >
          <Home className="w-4 h-4" />
          <span>Home</span>
        </Link>
        <Link
          href="/trades"
          className={`flex flex-col items-center justify-center gap-0.5 ${
            isActive("/trades")
              ? "text-[var(--accent)] font-medium"
              : "text-[var(--muted)]"
          }`}
        >
          <ListOrdered className="w-4 h-4" />
          <span>Trades</span>
        </Link>
        <div className="flex justify-center">
          <Link
            href="/trades/new"
            className="px-3 py-2 rounded-[4px] bg-[var(--accent)] text-[var(--accent-fg)] font-medium inline-flex items-center gap-1"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add</span>
          </Link>
        </div>
        <Link
          href="/strategies"
          className={`flex flex-col items-center justify-center gap-0.5 ${
            isActive("/strategies")
              ? "text-[var(--accent)] font-medium"
              : "text-[var(--muted)]"
          }`}
        >
          <CheckSquare className="w-4 h-4" />
          <span>Strategy</span>
        </Link>
        <Link
          href="/accounts"
          className={`flex flex-col items-center justify-center gap-0.5 ${
            isActive("/accounts")
              ? "text-[var(--accent)] font-medium"
              : "text-[var(--muted)]"
          }`}
        >
          <Wallet className="w-4 h-4" />
          <span>Accounts</span>
        </Link>
      </nav>
    </div>
  );
}
