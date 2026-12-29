"use client";

import React, { createContext, useContext, useEffect, useState } from "react";
import type { ThemePreference } from "@/lib/types/database";

interface ThemeContextValue {
  preference: ThemePreference;
  resolved: "light" | "dark";
  setPreference: (pref: ThemePreference, persistToServer?: boolean) => Promise<void>;
}

const ThemeContext = createContext<ThemeContextValue>({
  preference: "system",
  resolved: "light",
  setPreference: async () => {},
});

function resolveTheme(pref: ThemePreference): "light" | "dark" {
  if (pref === "light" || pref === "dark") return pref;
  if (typeof window !== "undefined" && window.matchMedia) {
    return window.matchMedia("(prefers-color-scheme: dark)").matches
      ? "dark"
      : "light";
  }
  return "light";
}

export function ThemeProvider({
  initialPreference = "system",
  children,
}: {
  initialPreference?: ThemePreference;
  children: React.ReactNode;
}) {
  const [preference, setPreferenceState] =
    useState<ThemePreference>(initialPreference);
  const [resolved, setResolved] = useState<"light" | "dark">(() =>
    initialPreference === "dark" ? "dark" : "light"
  );

  useEffect(() => {
    const apply = (pref: ThemePreference) => {
      const nextResolved = resolveTheme(pref);
      setResolved(nextResolved);
      const root = document.documentElement;
      if (nextResolved === "dark") {
        root.classList.add("dark");
      } else {
        root.classList.remove("dark");
      }
    };

    apply(preference);

    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const listener = () => {
      if (preference === "system") {
        apply("system");
      }
    };
    media.addEventListener("change", listener);
    return () => media.removeEventListener("change", listener);
  }, [preference]);

  const setPreference = async (
    pref: ThemePreference,
    persistToServer = true
  ) => {
    setPreferenceState(pref);
    document.cookie = `ledger_theme=${pref}; path=/; max-age=31536000; samesite=lax`;
    if (persistToServer) {
      try {
        await fetch("/api/profile/theme", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ theme_preference: pref }),
        });
      } catch {
        // Cookie still preserves preference locally if offline
      }
    }
  };

  return (
    <ThemeContext.Provider value={{ preference, resolved, setPreference }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  return useContext(ThemeContext);
}
