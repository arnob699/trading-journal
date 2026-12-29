"use client";

import React from "react";
import { Monitor, Moon, Sun } from "lucide-react";
import { useTheme } from "@/components/theme-provider";
import type { Profile, ThemePreference } from "@/lib/types/database";

export function SettingsClient({ profile }: { profile: Profile }) {
  const { preference, setPreference } = useTheme();

  const options: Array<{
    value: ThemePreference;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { value: "light", label: "Light", icon: Sun },
    { value: "dark", label: "Dark", icon: Moon },
    { value: "system", label: "System", icon: Monitor },
  ];

  return (
    <div className="space-y-4 max-w-2xl">
      <div>
        <h1 className="text-base font-semibold text-[var(--text)]">Settings</h1>
        <p className="text-xs text-[var(--muted)]">
          Theme preference is saved to your trader profile across devices.
        </p>
      </div>

      {/* Theme Selector */}
      <div className="border border-[var(--border)] bg-[var(--surface)] rounded-[6px] p-4 space-y-3 text-xs">
        <div className="font-semibold text-[var(--text)]">Appearance</div>
        <div className="grid grid-cols-3 gap-2">
          {options.map(({ value, label, icon: Icon }) => {
            const active = preference === value;
            return (
              <button
                key={value}
                type="button"
                onClick={() => setPreference(value)}
                className={`py-2.5 px-3 rounded-[4px] border flex items-center justify-center gap-2 font-medium ${
                  active
                    ? "border-[var(--accent-border)] bg-[var(--accent-tint)] text-[var(--accent)]"
                    : "border-[var(--border)] bg-[var(--surface)] text-[var(--text-2)] hover:bg-[var(--subtle)]"
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Profile Metadata */}
      <div className="border border-[var(--border)] bg-[var(--surface)] rounded-[6px] p-4 space-y-2 text-xs tabular">
        <div className="font-semibold text-[var(--text)] border-b border-[var(--border-soft)] pb-2">
          Trader Profile
        </div>
        <div className="flex justify-between py-1">
          <span className="text-[var(--muted)]">Username</span>
          <span className="text-[var(--text)] font-medium">@{profile.username}</span>
        </div>
        <div className="flex justify-between py-1">
          <span className="text-[var(--muted)]">Role</span>
          <span className="text-[var(--text)] capitalize">{profile.role}</span>
        </div>
        <div className="flex justify-between py-1">
          <span className="text-[var(--muted)]">Registered Date (Asia/Dhaka)</span>
          <span className="text-[var(--text)]">{profile.registered_date_dhaka}</span>
        </div>
        <div className="flex justify-between py-1">
          <span className="text-[var(--muted)]">First Required Feedback Date</span>
          <span className="text-[var(--text)]">{profile.first_feedback_required_date}</span>
        </div>
      </div>
    </div>
  );
}
