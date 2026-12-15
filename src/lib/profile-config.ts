export const PROFILE_ACCENTS = [
  { id: "auto", label: "Auto from banner", jp: "自動", tint: null, light: null, dark: null },
  { id: "shu", label: "Shu (Vermillion)", jp: "朱色", tint: "#d85531", light: "#cf3f24", dark: "#e55335" },
  { id: "ai", label: "Ai (Indigo)", jp: "藍色", tint: "#4672a6", light: "#2f5a8c", dark: "#93b4dc" },
  { id: "akane", label: "Akane (Madder)", jp: "茜色", tint: "#c24848", light: "#b53c3c", dark: "#e07a7a" },
  { id: "sakura", label: "Sakura (Blossom)", jp: "桜色", tint: "#d46e92", light: "#b84f74", dark: "#e89ab5" },
  { id: "matcha", label: "Matcha (Tea)", jp: "抹茶色", tint: "#4a8b5c", light: "#387549", dark: "#7bc28f" },
  { id: "fuji", label: "Fuji (Wisteria)", jp: "藤色", tint: "#7d6bc4", light: "#6453ad", dark: "#afa2e8" },
  { id: "kohaku", label: "Kohaku (Amber)", jp: "琥珀色", tint: "#c98a2c", light: "#a66d17", dark: "#e6b05c" },
  { id: "asagi", label: "Asagi (Teal)", jp: "浅葱色", tint: "#2d8a99", light: "#207280", dark: "#66bcc9" },
  { id: "none", label: "None (Ink)", jp: "墨", tint: null, light: null, dark: null },
] as const;

export type ProfileAccentId = (typeof PROFILE_ACCENTS)[number]["id"];

export const JLPT_LEVELS = ["N5", "N4", "N3", "N2", "N1", "Native"] as const;
export type JlptLevel = (typeof JLPT_LEVELS)[number];

export const JLPT_TARGETS = ["N5", "N4", "N3", "N2", "N1"] as const;
export type JlptTarget = (typeof JLPT_TARGETS)[number];

export const FOCUS_TAG_OPTIONS = [
  "Anime",
  "Manga",
  "Visual Novels",
  "Light Novels",
  "Web Novels",
  "Books",
  "Eroge",
  "Doujinshi",
  "Games",
  "Podcasts",
  "Drama CDs",
  "News",
] as const;
export type FocusTag = (typeof FOCUS_TAG_OPTIONS)[number];

export const BANNER_POSITIONS = ["top", "center", "bottom"] as const;
export type BannerPosition = (typeof BANNER_POSITIONS)[number];

export const FAVORITES_LAYOUTS = ["row", "grid3x3"] as const;
export type FavoritesLayout = (typeof FAVORITES_LAYOUTS)[number];

export interface ProfileSectionsConfig {
  heatmap: boolean;
  currentlyImmersing: boolean;
  favorites: boolean;
  studyStats: boolean;
  difficultyProfile: boolean;
  topTitles: boolean;
  recentSessions: boolean;
  mediaSplit: boolean;
  finished: boolean;
  highlights: boolean;
  seasonalBingo: boolean;
}

export const DEFAULT_PROFILE_SECTIONS: ProfileSectionsConfig = {
  heatmap: true,
  currentlyImmersing: true,
  favorites: true,
  studyStats: true,
  difficultyProfile: true,
  topTitles: true,
  recentSessions: true,
  mediaSplit: true,
  finished: true,
  highlights: true,
  seasonalBingo: true,
};

export interface ProfileConfig {
  accent?: ProfileAccentId;
  tagline?: string | null;
  jlptLevel?: JlptLevel | null;
  jlptTarget?: JlptTarget | null;
  learningSince?: number | null;
  focusTags?: string[];
  favorites?: string[];
  favoritesLayout?: FavoritesLayout;
  bannerPosition?: BannerPosition;
  pinnedPostId?: string | null;
  sections?: Partial<ProfileSectionsConfig>;
}

export const TAGLINE_MAX_LENGTH = 100;
export const MAX_FOCUS_TAGS = 3;
export const MAX_FAVORITES = 9;

const ACCENT_IDS = new Set<string>(PROFILE_ACCENTS.map((a) => a.id));
const JLPT_LEVEL_SET = new Set<string>(JLPT_LEVELS);
const JLPT_TARGET_SET = new Set<string>(JLPT_TARGETS);
const FOCUS_TAG_SET = new Set<string>(FOCUS_TAG_OPTIONS);
const BANNER_POS_SET = new Set<string>(BANNER_POSITIONS);
const FAV_LAYOUT_SET = new Set<string>(FAVORITES_LAYOUTS);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function getAccentPreset(id: ProfileAccentId | undefined) {
  return PROFILE_ACCENTS.find((a) => a.id === id) ?? PROFILE_ACCENTS[0];
}

export function accentTintOf(id: ProfileAccentId | undefined): string | null {
  return getAccentPreset(id).tint;
}

export function profileThemeAttr(id: ProfileAccentId | undefined): Exclude<ProfileAccentId, "auto"> | undefined {
  if (!id || id === "auto") return undefined;
  return id;
}

export function resolveProfileSections(cfg: ProfileConfig | null | undefined): ProfileSectionsConfig {
  return {
    ...DEFAULT_PROFILE_SECTIONS,
    ...(cfg?.sections ?? {}),
  };
}

export function sanitizeProfileConfig(raw: unknown): ProfileConfig {
  if (!raw || typeof raw !== "object") return {};
  const r = raw as Record<string, unknown>;
  const out: ProfileConfig = {};

  if (typeof r.accent === "string" && ACCENT_IDS.has(r.accent)) {
    out.accent = r.accent as ProfileAccentId;
  }

  if (typeof r.tagline === "string") {
    const clean = r.tagline.replace(/\s+/g, " ").trim().slice(0, TAGLINE_MAX_LENGTH);
    out.tagline = clean || null;
  } else if (r.tagline === null) {
    out.tagline = null;
  }

  if (typeof r.jlptLevel === "string" && JLPT_LEVEL_SET.has(r.jlptLevel)) {
    out.jlptLevel = r.jlptLevel as JlptLevel;
  } else if (r.jlptLevel === null) {
    out.jlptLevel = null;
  }

  if (typeof r.jlptTarget === "string" && JLPT_TARGET_SET.has(r.jlptTarget)) {
    out.jlptTarget = r.jlptTarget as JlptTarget;
  } else if (r.jlptTarget === null) {
    out.jlptTarget = null;
  }

  if (r.learningSince === null) {
    out.learningSince = null;
  } else if (typeof r.learningSince === "number" || (typeof r.learningSince === "string" && /^\d{4}$/.test(r.learningSince.trim()))) {
    const yr = Number(r.learningSince);
    const maxYr = new Date().getUTCFullYear() + 1;
    if (Number.isInteger(yr) && yr >= 1970 && yr <= maxYr) {
      out.learningSince = yr;
    }
  }

  if (Array.isArray(r.focusTags)) {
    const tags: string[] = [];
    for (const t of r.focusTags) {
      if (typeof t === "string" && FOCUS_TAG_SET.has(t) && !tags.includes(t)) {
        tags.push(t);
        if (tags.length >= MAX_FOCUS_TAGS) break;
      }
    }
    out.focusTags = tags;
  }

  if (Array.isArray(r.favorites)) {
    const favs: string[] = [];
    for (const id of r.favorites) {
      if (typeof id === "string" && UUID_RE.test(id)) {
        const lower = id.toLowerCase();
        if (!favs.includes(lower)) {
          favs.push(lower);
          if (favs.length >= MAX_FAVORITES) break;
        }
      }
    }
    out.favorites = favs;
  }

  if (typeof r.favoritesLayout === "string" && FAV_LAYOUT_SET.has(r.favoritesLayout)) {
    out.favoritesLayout = r.favoritesLayout as FavoritesLayout;
  }

  if (typeof r.bannerPosition === "string" && BANNER_POS_SET.has(r.bannerPosition)) {
    out.bannerPosition = r.bannerPosition as BannerPosition;
  }

  if (r.pinnedPostId === null) {
    out.pinnedPostId = null;
  } else if (typeof r.pinnedPostId === "string" && UUID_RE.test(r.pinnedPostId)) {
    out.pinnedPostId = r.pinnedPostId.toLowerCase();
  }

  if (r.sections && typeof r.sections === "object") {
    const secInput = r.sections as Record<string, unknown>;
    const secOut: Partial<ProfileSectionsConfig> = {};
    for (const key of Object.keys(DEFAULT_PROFILE_SECTIONS) as (keyof ProfileSectionsConfig)[]) {
      if (typeof secInput[key] === "boolean") {
        secOut[key] = secInput[key] as boolean;
      }
    }
    if (Object.keys(secOut).length > 0) out.sections = secOut;
  }

  return out;
}
