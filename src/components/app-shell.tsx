"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Award,
  BarChart2,
  Bot,
  Calendar,
  CheckSquare,
  ClipboardCheck,
  Globe,
  Home,
  ListOrdered,
  LogOut,
  Menu,
  MessageSquare,
  Monitor,
  Moon,
  Plus,
  Settings,
  Shield,
  Sun,
  Trophy,
  Wallet,
  Wrench,
  X,
} from "lucide-react";
import { useTheme } from "@/components/theme-provider";
import { formatDhakaDisplay } from "@/lib/time/dhaka";
import { getFrameBorderClass } from "@/lib/streaks/badges";
import { NotificationsBell } from "@/components/notifications-bell";
import type { Profile, ThemePreference } from "@/lib/types/database";

const SIDEBAR_ITEMS = [
  { href: "/", label: "Home", icon: Home },
  { href: "/calendar", label: "Calendar", icon: Calendar },
  { href: "/trades", label: "Trades", icon: ListOrdered },
  { href: "/analytics", label: "Analytics", icon: BarChart2 },
  { href: "/strategies", label: "Strategies", icon: CheckSquare },
  { href: "/feedback", label: "Feedback", icon: ClipboardCheck },
  { href: "/leaderboard", label: "Leaderboard", icon: Trophy },
  { href: "/chat", label: "Public Chat", icon: Globe },
  { href: "/friends", label: "Friends & Chat", icon: MessageSquare },
  { href: "/rewards", label: "Streaks & Badges", icon: Award },
  { href: "/tools", label: "Tools", icon: Wrench },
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
  const [moreOpen, setMoreOpen] = useState(false);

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
    href === "/"
      ? pathname === "/"
      : pathname.startsWith(href) && pathname !== "/trades/new";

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
            {profile.role === "admin" && (
              <Link
                href="/admin"
                className={`flex items-center gap-2.5 px-2.5 py-2 rounded-[4px] text-xs font-medium transition-colors ${
                  isActive("/admin")
                    ? "bg-[var(--accent-tint)] text-[var(--accent)] border border-[var(--accent-border)]"
                    : "text-[var(--text-2)] hover:bg-[var(--subtle)] border border-transparent"
                }`}
              >
                <Shield className="w-4 h-4 shrink-0" />
                <span>Admin Panel</span>
              </Link>
            )}
            <div
              aria-disabled="true"
              className="flex items-center gap-2.5 px-2.5 py-2 rounded-[4px] text-xs font-medium text-[var(--muted)] border border-transparent cursor-not-allowed select-none"
            >
              <Bot className="w-4 h-4 shrink-0" />
              <span>AI Assistant</span>
              <span className="ml-auto px-1.5 py-0.5 rounded-[3px] border border-[var(--border)] bg-[var(--subtle)] text-[10px]">
                Coming Soon
              </span>
            </div>
          </nav>
        </div>

        <div className="space-y-2 pt-3 border-t border-[var(--border-soft)] text-xs">
          <div
            className={`px-2 py-1.5 rounded-[4px] bg-[var(--subtle)] flex items-center justify-between ${getFrameBorderClass(
              profile.active_frame_code
            )}`}
          >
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
            <NotificationsBell userId={profile.id} />
            <button
              type="button"
              onClick={() => setPreference(nextTheme())}
              className="md:hidden px-2 py-1.5 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text-2)] inline-flex items-center gap-1"
              aria-label="Toggle theme"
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

      {/* Mobile More Sheet */}
      {moreOpen && (
        <div
          className="md:hidden fixed inset-0 z-40 bg-black/50 flex items-end"
          onClick={() => setMoreOpen(false)}
        >
          <div
            className="w-full bg-[var(--surface)] border-t border-[var(--border)] rounded-t-[8px] p-4 space-y-2 text-xs"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-2 border-b border-[var(--border-soft)]">
              <span className="font-semibold text-[var(--text)]">
                @{profile.username}
              </span>
              <button
                type="button"
                onClick={() => setMoreOpen(false)}
                className="p-1 text-[var(--muted)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {[
              { href: "/chat", label: "Public Chat", icon: Globe },
              { href: "/friends", label: "Friends & Chat", icon: MessageSquare },
              { href: "/rewards", label: "Streaks & Badges", icon: Award },
              { href: "/tools", label: "Tools & Calculators", icon: Wrench },
              { href: "/leaderboard", label: "Leaderboard & Traders", icon: Trophy },
              { href: "/analytics", label: "Analytics & Filters", icon: BarChart2 },
              { href: "/feedback", label: "Daily Feedback & Discipline", icon: ClipboardCheck },
              { href: "/strategies", label: "Strategy Library", icon: CheckSquare },
              { href: "/accounts", label: "Accounts & Prop Firms", icon: Wallet },
              { href: "/settings", label: "Settings", icon: Settings },
              ...(profile.role === "admin"
                ? [{ href: "/admin", label: "Admin Panel", icon: Shield }]
                : []),
            ].map(({ href, label, icon: Icon }) => (
              <Link
                key={href}
                href={href}
                onClick={() => setMoreOpen(false)}
                className="flex items-center gap-2.5 px-3 py-2.5 rounded-[4px] border border-[var(--border-soft)] bg-[var(--subtle)] text-[var(--text)] font-medium"
              >
                <Icon className="w-4 h-4 text-[var(--muted)]" />
                <span>{label}</span>
              </Link>
            ))}
            <div
              aria-disabled="true"
              className="flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-[4px] border border-[var(--border-soft)] bg-[var(--subtle)]/50 text-[var(--muted)] cursor-not-allowed select-none"
            >
              <span className="inline-flex items-center gap-2.5">
                <Bot className="w-4 h-4" />
                <span>AI Assistant</span>
              </span>
              <span className="px-1.5 py-0.5 rounded-[3px] border border-[var(--border)] bg-[var(--surface)] text-[10px]">
                Coming Soon
              </span>
            </div>
            <button
              type="button"
              onClick={handleSignOut}
              disabled={signingOut}
              className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-[4px] border border-[var(--border-soft)] text-[var(--text-2)]"
            >
              <LogOut className="w-4 h-4" />
              <span>{signingOut ? "Signing out..." : "Sign out"}</span>
            </button>
          </div>
        </div>
      )}

      {/* Phone Bottom Navigation (One-hand central Add Trade button) */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 border-t border-[var(--border)] bg-[var(--surface)] grid grid-cols-5 items-center h-14 text-[11px] z-30">
        <Link
          href="/"
          className={`flex flex-col items-center justify-center gap-0.5 ${
            isActive("/")
              ? "text-[var(--accent)] font-medium"
              : "text-[var(--muted)]"
          }`}
        >
          <Home className="w-4 h-4" />
          <span>Home</span>
        </Link>
        <Link
          href="/calendar"
          className={`flex flex-col items-center justify-center gap-0.5 ${
            isActive("/calendar")
              ? "text-[var(--accent)] font-medium"
              : "text-[var(--muted)]"
          }`}
        >
          <Calendar className="w-4 h-4" />
          <span>Calendar</span>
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
        <button
          type="button"
          onClick={() => setMoreOpen(true)}
          className="flex flex-col items-center justify-center gap-0.5 text-[var(--muted)]"
        >
          <Menu className="w-4 h-4" />
          <span>More</span>
        </button>
      </nav>
    </div>
  );
}
