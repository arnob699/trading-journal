import type { BadgeCategory } from "@/lib/types/database";

export const STREAK_MILESTONES = [3, 7, 30, 100, 365] as const;
export type StreakMilestone = (typeof STREAK_MILESTONES)[number];

export interface BadgeCatalogEntry {
  badgeCode: string;
  frameCode: string;
  category: BadgeCategory;
  thresholdDays: StreakMilestone;
  title: string;
  subtitle: string;
  frameName: string;
  prominent: boolean;
}

export const BADGE_CATALOG: BadgeCatalogEntry[] = [
  // Prominent Discipline (Consecutive On-Time Daily Feedback) Badges
  {
    badgeCode: "discipline_3d",
    frameCode: "frame_disc_3",
    category: "feedback_streak",
    thresholdDays: 3,
    title: "3d Discipline",
    subtitle: "3 consecutive on-time daily reviews",
    frameName: "Cobalt Edge",
    prominent: true,
  },
  {
    badgeCode: "discipline_7d",
    frameCode: "frame_disc_7",
    category: "feedback_streak",
    thresholdDays: 7,
    title: "7d Discipline",
    subtitle: "Full week of zero missed feedback",
    frameName: "Steady Line",
    prominent: true,
  },
  {
    badgeCode: "discipline_30d",
    frameCode: "frame_disc_30",
    category: "feedback_streak",
    thresholdDays: 30,
    title: "30d Discipline",
    subtitle: "30 trading days on-time reflection",
    frameName: "Iron Process",
    prominent: true,
  },
  {
    badgeCode: "discipline_100d",
    frameCode: "frame_disc_100",
    category: "feedback_streak",
    thresholdDays: 100,
    title: "100d Discipline",
    subtitle: "100 days unwavering daily process",
    frameName: "Blue Standard",
    prominent: true,
  },
  {
    badgeCode: "discipline_365d",
    frameCode: "frame_disc_365",
    category: "feedback_streak",
    thresholdDays: 365,
    title: "365d Discipline",
    subtitle: "One full year of on-time reviews",
    frameName: "Grandmaster Process",
    prominent: true,
  },
  // Secondary Daily Check-In (Login Streak) Badges
  {
    badgeCode: "login_3d",
    frameCode: "frame_login_3",
    category: "login_streak",
    thresholdDays: 3,
    title: "3d Check-In",
    subtitle: "3 consecutive Dhaka days claimed",
    frameName: "Slate Trim",
    prominent: false,
  },
  {
    badgeCode: "login_7d",
    frameCode: "frame_login_7",
    category: "login_streak",
    thresholdDays: 7,
    title: "7d Check-In",
    subtitle: "7 consecutive Dhaka days claimed",
    frameName: "Steel Trim",
    prominent: false,
  },
  {
    badgeCode: "login_30d",
    frameCode: "frame_login_30",
    category: "login_streak",
    thresholdDays: 30,
    title: "30d Check-In",
    subtitle: "30 consecutive Dhaka days claimed",
    frameName: "Anchor Trim",
    prominent: false,
  },
  {
    badgeCode: "login_100d",
    frameCode: "frame_login_100",
    category: "login_streak",
    thresholdDays: 100,
    title: "100d Check-In",
    subtitle: "100 consecutive Dhaka days claimed",
    frameName: "Graphite Trim",
    prominent: false,
  },
  {
    badgeCode: "login_365d",
    frameCode: "frame_login_365",
    category: "login_streak",
    thresholdDays: 365,
    title: "365d Check-In",
    subtitle: "365 consecutive Dhaka days claimed",
    frameName: "Obsidian Trim",
    prominent: false,
  },
];

const BADGE_MAP = new Map(BADGE_CATALOG.map((b) => [b.badgeCode, b]));

export function getBadgeMeta(badgeCode: string): BadgeCatalogEntry | null {
  return BADGE_MAP.get(badgeCode) ?? null;
}

/**
 * Clean 1px/2px neutral + Cobalt Blue profile frame trims (no gradients or glow blobs).
 */
export function getFrameBorderClass(frameCode: string | null | undefined): string {
  switch (frameCode) {
    case "frame_disc_365":
      return "border-2 border-[var(--accent)] ring-1 ring-[var(--accent)]";
    case "frame_disc_100":
      return "border-2 border-[var(--accent)]";
    case "frame_disc_30":
      return "border border-[var(--accent)] border-l-4";
    case "frame_disc_7":
      return "border border-[var(--accent)] border-l-2";
    case "frame_disc_3":
      return "border border-[var(--accent-border)]";
    case "frame_login_365":
    case "frame_login_100":
      return "border border-[var(--text)]";
    case "frame_login_30":
    case "frame_login_7":
    case "frame_login_3":
      return "border border-[var(--border)]";
    default:
      return "border border-[var(--border)]";
  }
}

/**
 * Computes effective current login streak for Asia/Dhaka today (`YYYY-MM-DD`):
 * If the trader neither claimed today nor yesterday, their active streak has reset to 0,
 * while `longestStreak` stays preserved permanently.
 */
export function computeEffectiveLoginStreak(params: {
  storedCurrentStreak: number;
  storedLongestStreak: number;
  lastClaimedDate: string | null;
  todayDhaka: string;
}): {
  effectiveCurrentStreak: number;
  longestStreak: number;
  claimedToday: boolean;
} {
  const { storedCurrentStreak, storedLongestStreak, lastClaimedDate, todayDhaka } =
    params;

  if (!lastClaimedDate) {
    return {
      effectiveCurrentStreak: 0,
      longestStreak: storedLongestStreak,
      claimedToday: false,
    };
  }

  if (lastClaimedDate === todayDhaka) {
    return {
      effectiveCurrentStreak: storedCurrentStreak,
      longestStreak: Math.max(storedLongestStreak, storedCurrentStreak),
      claimedToday: true,
    };
  }

  const todayMs = Date.parse(`${todayDhaka}T00:00:00Z`);
  const yesterdayStr = new Date(todayMs - 86400 * 1000)
    .toISOString()
    .slice(0, 10);

  if (lastClaimedDate === yesterdayStr) {
    return {
      effectiveCurrentStreak: storedCurrentStreak,
      longestStreak: Math.max(storedLongestStreak, storedCurrentStreak),
      claimedToday: false,
    };
  }

  return {
    effectiveCurrentStreak: 0,
    longestStreak: storedLongestStreak,
    claimedToday: false,
  };
}

/**
 * Returns top discipline badge (prominent) + top login check-in badge for compact chat display.
 */
export function getFeaturedAuthorBadges(
  badges: Array<{ badge_category: BadgeCategory; threshold_days: number; badge_code: string }>
): {
  topDiscipline: BadgeCatalogEntry | null;
  topLogin: BadgeCatalogEntry | null;
} {
  let topDiscipline: BadgeCatalogEntry | null = null;
  let topLogin: BadgeCatalogEntry | null = null;

  for (const b of badges) {
    const meta = getBadgeMeta(b.badge_code);
    if (!meta) continue;
    if (meta.category === "feedback_streak") {
      if (!topDiscipline || meta.thresholdDays > topDiscipline.thresholdDays) {
        topDiscipline = meta;
      }
    } else if (meta.category === "login_streak") {
      if (!topLogin || meta.thresholdDays > topLogin.thresholdDays) {
        topLogin = meta;
      }
    }
  }

  return { topDiscipline, topLogin };
}
