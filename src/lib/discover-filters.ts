/**
 * The /discover/[medium] filters: their URL form, and the pure logic around it (parsing,
 * canonical query strings, active-filter chips). Shared by the server query
 * (src/lib/discover-catalog.ts), the filter bar and saved filters.
 */
import { JITEN_GENRES } from "@/lib/jiten-genres";
import { cleanTags } from "@/lib/nsfw";

export const CATALOG_MEDIA = ["anime", "manga", "visual_novel", "light_novel"] as const;
export type CatalogMedium = (typeof CATALOG_MEDIA)[number];
export const isCatalogMedium = (v: string): v is CatalogMedium => (CATALOG_MEDIA as readonly string[]).includes(v);

export const MEDIUM_LABELS: Record<CatalogMedium, string> = {
  anime: "Anime",
  manga: "Manga",
  visual_novel: "Visual novels",
  light_novel: "Light novels",
};

export const SORTS = ["recommended", "popular", "community", "rating", "easiest", "hardest", "shortest", "slowest_speech", "newest"] as const;
export type CatalogSort = (typeof SORTS)[number];
export const SORT_LABELS: Record<CatalogSort, string> = {
  recommended: "Recommended for you",
  popular: "Most popular",
  community: "Most tracked here",
  rating: "Highest rated",
  easiest: "Easiest first",
  hardest: "Hardest first",
  shortest: "Shortest first",
  slowest_speech: "Slowest speech",
  newest: "Newest",
};

export const LENGTHS = ["short", "medium", "long", "epic"] as const;
export type LengthBand = (typeof LENGTHS)[number];
/** Upper bounds (exclusive) of short, medium and long: characters, or episodes for anime. */
export const LENGTH_BOUNDS: Record<CatalogMedium, [number, number, number]> = {
  anime: [8, 14, 27],
  manga: [80_000, 250_000, 700_000],
  light_novel: [120_000, 400_000, 1_200_000],
  visual_novel: [150_000, 400_000, 900_000],
};
export const LENGTH_HINTS: Record<CatalogMedium, Record<LengthBand, string>> = {
  anime: { short: "Up to 7 episodes", medium: "8–13 episodes", long: "14–26 episodes", epic: "27+ episodes" },
  manga: { short: "Under 80k characters", medium: "80k–250k", long: "250k–700k", epic: "Over 700k" },
  light_novel: { short: "Under 120k characters", medium: "120k–400k", long: "400k–1.2M", epic: "Over 1.2M" },
  visual_novel: { short: "Under 150k characters", medium: "150k–400k", long: "400k–900k", epic: "Over 900k" },
};

/** Jiten difficulty presets. "level" is resolved from the learner's own level on the server. */
export const DIFFICULTY_PRESETS = {
  beginner: { label: "Beginner (up to 1.8)", min: null, max: 1.8 },
  intermediate: { label: "Intermediate (1.8–3.0)", min: 1.8, max: 3 },
  advanced: { label: "Advanced (3.0 and up)", min: 3, max: null },
} as const;
export const AROUND_LEVEL = 0.4;

export const VN_LENGTH_LABELS: Record<number, string> = { 1: "Very short (under 2 h)", 2: "Short (2–10 h)", 3: "Medium (10–30 h)", 4: "Long (30–50 h)", 5: "Very long (over 50 h)" };
/** VNDB's names for technical tags worth a checkbox. */
export const VN_TECH_TAGS = ["Kinetic Novel", "ADV", "NVL", "Linear Plot", "Multiple Endings", "Few Choices"] as const;
export const VN_PLATFORMS: Record<string, string> = {
  win: "Windows",
  swi: "Switch",
  sw2: "Switch 2",
  web: "Web",
  and: "Android",
  ios: "iOS",
  lin: "Linux",
  mac: "Mac",
  ps5: "PS5",
  ps4: "PS4",
  ps3: "PS3",
  ps2: "PS2",
  ps1: "PlayStation",
  psv: "PS Vita",
  psp: "PSP",
  nds: "DS",
  n3d: "3DS",
  drc: "Dreamcast",
  sat: "Saturn",
  dos: "DOS",
  p98: "PC-98",
  vnd: "VNDS",
  dvd: "DVD player",
  xbo: "Xbox One",
  xxs: "Xbox Series",
  xb3: "Xbox 360",
};
export const platformLabel = (p: string) => VN_PLATFORMS[p] ?? p.toUpperCase();
export const FILTER_PLATFORMS = ["win", "swi", "web", "and", "lin"] as const;

export const DEMOGRAPHICS = ["Shounen", "Seinen", "Shoujo", "Josei"] as const;
export const ANIME_FORMATS = { tv: "TV series", movie: "Film", ova: "OVA & specials" } as const;
export type AnimeFormat = keyof typeof ANIME_FORMATS;

/** Offered as suggestions and one-click chips. Any other Jiten or VNDB tag can be typed. */
export const COMMON_TAGS: Record<CatalogMedium, readonly string[]> = {
  anime: ["Slice of Life", "Comedy", "Romance", "School", "Iyashikei", "Fantasy", "Mystery", "Sports", "Music", "Coming of Age", "Isekai", "Food"],
  manga: ["Slice of Life", "Comedy", "Romance", "School", "Fantasy", "Mystery", "Episodic", "Family", "Food", "Coming of Age", "Supernatural", "Work"],
  light_novel: ["Romance", "Slice of Life", "Fantasy", "Isekai", "Mystery", "School", "Comedy", "Magic", "Coming of Age", "Detective", "Supernatural", "Sci-Fi"],
  visual_novel: ["Romance", "Slice of Life", "Mystery", "School", "Drama", "Comedy", "Fantasy", "Horror", "Nakige", "Sci-Fi", "Friendship", "High School Student Protagonist"],
};
export const ALL_SUGGESTED_TAGS = [...new Set([...Object.values(JITEN_GENRES).filter((g) => g !== "Adult Only"), ...Object.values(COMMON_TAGS).flat()])].sort();

export interface CatalogFilters {
  q: string;
  minDiff: number | null;
  maxDiff: number | null;
  /** "Around my level": overrides min/max when the learner has a level. */
  aroundLevel: boolean;
  length: LengthBand | null;
  tags: string[];
  excludeTags: string[];
  /** Show titles with the account's muted tags for this search. */
  ignoreMuted: boolean;
  nsfw: "safe" | "all" | "nsfw_only";
  hideOwned: boolean;
  hideFinished: boolean;
  includeSequels: boolean;
  yearMin: number | null;
  yearMax: number | null;
  // Anime
  maxSpeechSpeed: number | null;
  /** "2026-FALL" */
  season: string | null;
  format: AnimeFormat | null;
  // Anime, light novels
  minDialoguePct: number | null;
  // Manga
  minChars: number | null;
  maxChars: number | null;
  minVolumes: number | null;
  maxVolumes: number | null;
  status: "completed" | "ongoing" | null;
  demographic: (typeof DEMOGRAPHICS)[number] | null;
  // Visual novels
  voiced: "full" | "partial" | null;
  vnLength: number | null;
  tech: string[];
  platform: (typeof FILTER_PLATFORMS)[number] | null;
  freeware: boolean;
  hasJiten: boolean;
  // Light novels
  webNovel: "include" | "only" | "exclude";
  sort: CatalogSort;
  page: number;
}

export const DEFAULT_FILTERS: CatalogFilters = {
  q: "",
  minDiff: null,
  maxDiff: null,
  aroundLevel: false,
  length: null,
  tags: [],
  excludeTags: [],
  ignoreMuted: false,
  nsfw: "safe",
  hideOwned: false,
  hideFinished: false,
  includeSequels: false,
  yearMin: null,
  yearMax: null,
  maxSpeechSpeed: null,
  season: null,
  format: null,
  minDialoguePct: null,
  minChars: null,
  maxChars: null,
  minVolumes: null,
  maxVolumes: null,
  status: null,
  demographic: null,
  voiced: null,
  vnLength: null,
  tech: [],
  platform: null,
  freeware: false,
  hasJiten: false,
  webNovel: "include",
  sort: "recommended",
  page: 1,
};

export type RawParams = Record<string, string | string[] | undefined>;
const MAX_FILTER_TAGS = 12;

function reader(sp: RawParams | URLSearchParams) {
  const get = (key: string): string | undefined => {
    if (sp instanceof URLSearchParams) return sp.get(key) ?? undefined;
    const v = sp[key];
    return Array.isArray(v) ? v[0] : v;
  };
  const num = (key: string, min: number, max: number, int = false) => {
    const raw = get(key);
    if (raw == null || raw.trim() === "") return null;
    const n = Number(raw);
    if (!Number.isFinite(n)) return null;
    const c = Math.min(max, Math.max(min, n));
    return int ? Math.round(c) : c;
  };
  const oneOf = <T extends string>(key: string, values: readonly T[]): T | null => {
    const v = get(key);
    return v != null && (values as readonly string[]).includes(v) ? (v as T) : null;
  };
  const tags = (key: string) => cleanTags((get(key) ?? "").split(","), MAX_FILTER_TAGS);
  const flag = (key: string) => get(key) === "1";
  return { get, num, oneOf, tags, flag };
}

export interface FilterUrlOptions {
  defaultNsfw?: "safe" | "all";
}

/** Anything malformed falls back to its default. A medium's own facets are ignored on the others. */
export function parseFilters(medium: CatalogMedium, sp: RawParams | URLSearchParams, opts: FilterUrlOptions = {}): CatalogFilters {
  const defaultNsfw = opts.defaultNsfw ?? "safe";
  const r = reader(sp);
  const f: CatalogFilters = {
    ...DEFAULT_FILTERS,
    q: (r.get("q") ?? "").trim().slice(0, 100),
    minDiff: r.num("minDiff", 0, 5),
    maxDiff: r.num("maxDiff", 0, 5),
    aroundLevel: r.get("level") === "mine",
    length: r.oneOf("length", LENGTHS),
    tags: r.tags("tags"),
    excludeTags: r.tags("excludeTags"),
    ignoreMuted: r.get("muted") === "off",
    nsfw: r.oneOf("nsfw", ["safe", "all", "nsfw_only"]) ?? defaultNsfw,
    hideOwned: r.flag("hideOwned"),
    hideFinished: r.flag("hideFinished"),
    includeSequels: r.flag("includeSequels"),
    yearMin: r.num("yearMin", 1900, 2100, true),
    yearMax: r.num("yearMax", 1900, 2100, true),
    sort: r.oneOf("sort", SORTS) ?? "recommended",
    page: r.num("page", 1, 10_000, true) ?? 1,
  };
  if (f.minDiff != null && f.maxDiff != null && f.minDiff > f.maxDiff) [f.minDiff, f.maxDiff] = [f.maxDiff, f.minDiff];
  if (medium === "anime") {
    f.maxSpeechSpeed = r.num("maxSpeechSpeed", 100, 1000, true);
    f.season = /^\d{4}-(WINTER|SPRING|SUMMER|FALL)$/.test(r.get("season") ?? "") ? r.get("season")! : null;
    f.format = r.oneOf("format", Object.keys(ANIME_FORMATS) as AnimeFormat[]);
  } else if (f.sort === "slowest_speech") f.sort = "recommended";
  if (medium === "anime" || medium === "light_novel") f.minDialoguePct = r.num("minDialoguePct", 0, 100, true);
  if (medium === "manga") {
    f.minChars = r.num("minChars", 0, 100_000_000, true);
    f.maxChars = r.num("maxChars", 0, 100_000_000, true);
    f.minVolumes = r.num("minVolumes", 1, 1000, true);
    f.maxVolumes = r.num("maxVolumes", 1, 1000, true);
    f.status = r.oneOf("status", ["completed", "ongoing"]);
    f.demographic = r.oneOf("demographic", DEMOGRAPHICS);
  }
  if (medium === "visual_novel") {
    f.voiced = r.oneOf("voiced", ["full", "partial"]);
    f.vnLength = r.num("vnLength", 1, 5, true);
    f.tech = r.tags("tech");
    f.platform = r.oneOf("platform", FILTER_PLATFORMS);
    f.freeware = r.flag("freeware");
    f.hasJiten = r.flag("hasJiten");
  }
  if (medium === "light_novel") f.webNovel = r.oneOf("webNovel", ["include", "only", "exclude"]) ?? "include";
  return f;
}

/** Canonical query string (no "?"): defaults left out, fixed key order, so equal filters give equal strings. */
export function filtersToQuery(f: Partial<CatalogFilters>, opts: FilterUrlOptions = {}): string {
  const defaultNsfw = opts.defaultNsfw ?? "safe";
  const p = new URLSearchParams();
  const set = (key: string, v: string | number | null | undefined) => {
    if (v != null && v !== "") p.set(key, String(v));
  };
  set("q", f.q);
  if (f.aroundLevel) set("level", "mine");
  else {
    set("minDiff", f.minDiff);
    set("maxDiff", f.maxDiff);
  }
  set("length", f.length);
  set("tags", f.tags?.join(","));
  set("excludeTags", f.excludeTags?.join(","));
  if (f.ignoreMuted) set("muted", "off");
  if (f.nsfw && f.nsfw !== defaultNsfw) set("nsfw", f.nsfw);
  for (const key of ["hideOwned", "hideFinished", "includeSequels", "freeware", "hasJiten"] as const) if (f[key]) set(key, 1);
  for (const key of ["yearMin", "yearMax", "maxSpeechSpeed", "season", "format", "minDialoguePct", "minChars", "maxChars", "minVolumes", "maxVolumes", "status", "demographic", "voiced", "vnLength", "platform"] as const)
    set(key, f[key]);
  set("tech", f.tech?.join(","));
  if (f.webNovel && f.webNovel !== "include") set("webNovel", f.webNovel);
  if (f.sort && f.sort !== "recommended") set("sort", f.sort);
  if (f.page && f.page > 1) set("page", f.page);
  return p.toString();
}

export function discoverHref(medium: CatalogMedium, f: Partial<CatalogFilters> = {}, opts?: FilterUrlOptions): string {
  const q = filtersToQuery(f, opts);
  return `/discover/${medium}${q ? `?${q}` : ""}`;
}

export interface FilterChip {
  key: string;
  label: string;
  /** The filters with just this one gone. */
  without: CatalogFilters;
}

const compact = (n: number) => (n >= 1_000_000 ? `${n / 1_000_000}M` : n >= 1000 ? `${Math.round(n / 1000)}k` : String(n));

/** One removable chip per active filter. Sorting and paging aren't filters. */
export function activeChips(f: CatalogFilters, opts: FilterUrlOptions = {}): FilterChip[] {
  const defaultNsfw = opts.defaultNsfw ?? "safe";
  const chips: FilterChip[] = [];
  const add = (key: string, label: string, patch: Partial<CatalogFilters>) => chips.push({ key, label, without: { ...f, ...patch, page: 1 } });
  if (f.q) add("q", `“${f.q}”`, { q: "" });
  if (f.aroundLevel) add("level", "Around my level", { aroundLevel: false });
  else if (f.minDiff != null || f.maxDiff != null) {
    const label = f.minDiff == null ? `Difficulty up to ${f.maxDiff}` : f.maxDiff == null ? `Difficulty ${f.minDiff} and up` : `Difficulty ${f.minDiff}–${f.maxDiff}`;
    add("diff", label, { minDiff: null, maxDiff: null });
  }
  if (f.length) add("length", `Length: ${f.length}`, { length: null });
  for (const t of f.tags) add(`tag:${t}`, t, { tags: f.tags.filter((x) => x !== t) });
  for (const t of f.tech) add(`tech:${t}`, t, { tech: f.tech.filter((x) => x !== t) });
  for (const t of f.excludeTags) add(`not:${t}`, `Not ${t}`, { excludeTags: f.excludeTags.filter((x) => x !== t) });
  if (f.ignoreMuted) add("muted", "Muted tags shown", { ignoreMuted: false });
  if (f.nsfw !== defaultNsfw) {
    const label = f.nsfw === "safe" ? "All-ages only" : f.nsfw === "all" ? "18+ included" : "18+ only";
    add("nsfw", label, { nsfw: defaultNsfw });
  }
  if (f.hideOwned) add("owned", "Not in my library", { hideOwned: false });
  if (f.hideFinished) add("finished", "Not finished", { hideFinished: false });
  if (f.includeSequels) add("sequels", "Sequels included", { includeSequels: false });
  if (f.yearMin != null || f.yearMax != null) add("year", `${f.yearMin ?? ""}–${f.yearMax ?? ""}`, { yearMin: null, yearMax: null });
  if (f.maxSpeechSpeed != null) add("speed", `Speech up to ${f.maxSpeechSpeed} mora/min`, { maxSpeechSpeed: null });
  if (f.season) {
    const [y, s] = f.season.split("-");
    add("season", `${s.charAt(0)}${s.slice(1).toLowerCase()} ${y}`, { season: null });
  }
  if (f.format) add("format", ANIME_FORMATS[f.format], { format: null });
  if (f.minDialoguePct != null) add("dialogue", `${f.minDialoguePct}%+ dialogue`, { minDialoguePct: null });
  if (f.minChars != null || f.maxChars != null)
    add("chars", `${f.minChars != null ? compact(f.minChars) : "0"}–${f.maxChars != null ? compact(f.maxChars) : "∞"} characters`, { minChars: null, maxChars: null });
  if (f.minVolumes != null || f.maxVolumes != null)
    add("volumes", f.maxVolumes == null ? `${f.minVolumes}+ volumes` : `${f.minVolumes ?? 1}–${f.maxVolumes} volumes`, { minVolumes: null, maxVolumes: null });
  if (f.status) add("status", f.status === "completed" ? "Completed" : "Ongoing", { status: null });
  if (f.demographic) add("demographic", f.demographic, { demographic: null });
  if (f.voiced) add("voiced", f.voiced === "full" ? "Fully voiced" : "Voiced, at least partially", { voiced: null });
  if (f.vnLength) add("vnLength", VN_LENGTH_LABELS[f.vnLength], { vnLength: null });
  if (f.platform) add("platform", platformLabel(f.platform), { platform: null });
  if (f.freeware) add("freeware", "Freeware", { freeware: false });
  if (f.hasJiten) add("hasJiten", "Scored by Jiten", { hasJiten: false });
  if (f.webNovel !== "include") add("webNovel", f.webNovel === "only" ? "Web novels only" : "No web novels", { webNovel: "include" });
  return chips;
}
