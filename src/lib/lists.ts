import type { ListVisibility } from "@/db/schema";

/** Limits and labels for community lists, shared by the editor and the server. No zod here: it would ship to the browser. */
export const LIST_TITLE_MAX = 120;
export const LIST_DESCRIPTION_MAX = 2000;
export const LIST_NOTE_MAX = 600;
/** A section heading inside a list ("Phase 1", "Season 2"). */
export const LIST_SECTION_MAX = 80;

/** The section each title is in, by id: a heading sits on a section's first title and runs to the next one. */
export function sectionsOf<T extends { id: string; section?: string | null }>(items: T[]): Map<string, string | null> {
  const out = new Map<string, string | null>();
  let current: string | null = null;
  for (const item of items) {
    current = item.section?.trim() || current;
    out.set(item.id, current);
  }
  return out;
}

/**
 * The titles shown, in runs under their section headings. Works on a filtered or paged slice
 * too: a section that continues from an earlier page gets its heading again.
 */
export function sectionRuns<T extends { id: string }>(shown: T[], sections: Map<string, string | null>): { heading: string | null; items: T[] }[] {
  const runs: { heading: string | null; items: T[] }[] = [];
  for (const item of shown) {
    const heading = sections.get(item.id) ?? null;
    const last = runs[runs.length - 1];
    if (last && last.heading === heading) last.items.push(item);
    else runs.push({ heading, items: [item] });
  }
  return runs;
}
export const LIST_COMMENT_MAX = 1500;
export const LIST_TAGS_MAX = 8;
export const LIST_ITEMS_MAX = 500;
export const LISTS_PER_USER_MAX = 200;
/** Titles "Add all to planning" takes per click. */
export const PLAN_BATCH = 50;

export const LIST_TAG_SUGGESTIONS = [
  "anime", "manga", "visual-novel", "light-novel", "beginner", "intermediate", "advanced", "progression",
  "romance", "slice-of-life", "mystery", "fantasy", "short", "listening", "reading",
] as const;

export const VISIBILITY_META: Record<ListVisibility, { label: string; hint: string }> = {
  public: { label: "Public", hint: "Anyone can find it." },
  unlisted: { label: "Unlisted", hint: "Only people with the link." },
  private: { label: "Private", hint: "Only you." },
};

/** "Slice of Life" → "slice-of-life". Keeps Japanese. */
export const listTag = (raw: string) =>
  raw.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "").slice(0, 30);

export interface ListInput {
  title: string;
  description?: string;
  visibility?: ListVisibility;
  isRanked?: boolean;
  isNsfw?: boolean;
  tags?: string[];
}

export const listPath = (slug: string) => `/lists/${slug}`;

export const LIST_SORTS = ["popular", "updated", "saved", "items", "newest"] as const;
export type ListSort = (typeof LIST_SORTS)[number];
export const LIST_SORT_LABELS: Record<ListSort, string> = {
  popular: "Popular",
  updated: "Recently updated",
  saved: "Most saved",
  items: "Most titles",
  newest: "Newest",
};

export const LIST_ITEM_SORTS = ["order", "easiest", "hardest", "shortest", "rated"] as const;
export type ListItemSort = (typeof LIST_ITEM_SORTS)[number];
export const LIST_ITEM_SORT_LABELS: Record<ListItemSort, string> = {
  order: "List order",
  easiest: "Easiest first",
  hardest: "Hardest first",
  shortest: "Shortest first",
  rated: "Highest rated",
};

type PlaceItem = { position: number; status: string | null };

/**
 * Where the viewer is on a list, from their own library rather than notes that go stale:
 * what they're on now (in progress or paused), and the next title after the furthest one
 * they've started that they haven't started yet. Nothing is "next" until they've begun.
 */
export function listPlace<T extends PlaceItem>(items: T[]): { current: T[]; nextUp: T | null } {
  const ordered = [...items].sort((a, b) => a.position - b.position);
  const started = (i: T) => i.status === "active" || i.status === "paused" || i.status === "finished";
  const fresh = (i: T) => i.status === null || i.status === "planning";
  const current = ordered.filter((i) => i.status === "active" || i.status === "paused");
  let last = -1;
  ordered.forEach((i, k) => {
    if (started(i)) last = k;
  });
  if (last < 0) return { current, nextUp: null };
  const nextUp = ordered.slice(last + 1).find(fresh) ?? ordered.find(fresh) ?? null;
  return { current, nextUp };
}
