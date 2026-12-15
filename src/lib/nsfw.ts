/** The account's adult-content setting. Pure, so client components can import it too. */
export const NSFW_MODES = ["safe", "blur", "show"] as const;
export type NsfwMode = (typeof NSFW_MODES)[number];

export const NSFW_MODE_META: Record<NsfwMode, { label: string; hint: string }> = {
  safe: { label: "Hide 18+ titles", hint: "They stay out of Discover, search and lists. Explicit covers are blurred where you run into one." },
  blur: { label: "Show 18+ titles, blur explicit covers", hint: "Click a blurred cover to see it." },
  show: { label: "Show everything", hint: "18+ titles are listed and no cover is blurred." },
};

export const MAX_MUTED_TAGS = 60;

/** The effective mode. Signed out is always safe; anything unrecognised is too. */
export function nsfwModeOf(user: { nsfwMode?: string | null; showAdultCovers?: boolean | null } | null | undefined): NsfwMode {
  if (!user) return "safe";
  if (user.nsfwMode === "blur" || user.nsfwMode === "show" || user.nsfwMode === "safe") return user.nsfwMode;
  return user.showAdultCovers === true ? "show" : "safe";
}

export const allowsAdult = (mode: NsfwMode): boolean => mode !== "safe";

/** Trimmed, deduplicated case-insensitively, capped. Keeps the first spelling seen. */
export function cleanTags(raw: unknown, max = MAX_MUTED_TAGS): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const t of raw) {
    if (typeof t !== "string") continue;
    const tag = t.replace(/[\s,]+/g, " ").trim().slice(0, 60);
    const key = tag.toLowerCase();
    if (!tag || seen.has(key)) continue;
    seen.add(key);
    out.push(tag);
    if (out.length >= max) break;
  }
  return out;
}

export const mutedTagsOf = (user: { mutedTags?: unknown } | null | undefined): string[] => cleanTags(user?.mutedTags);
