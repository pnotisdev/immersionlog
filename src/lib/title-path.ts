import type { mediaItems } from "@/db/schema";

/** Public and in-app title URLs (/titles/<slug>, /media/<slug>). Pure, so it's safe anywhere, including tests. */

type Item = typeof mediaItems.$inferSelect;

const UUID_EXACT = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const UUID_TAIL = /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

/** "Yotsuba&!" → "yotsuba-and", "Ōkami" → "okami". ASCII only; callers fall back to romaji or Unicode Japanese. */
export function slugify(s: string): string {
  return s
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
    .replace(/-+$/, "");
}

/**
 * Unicode slug keeping Japanese scripts (hiragana, katakana, kanji) alongside ASCII.
 * Used when neither the primary title nor romaji yields an ASCII slug, e.g. "先輩はおとこのこ".
 */
export function slugifyUnicode(s: string): string {
  return s
    .normalize("NFKC")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}a-z0-9]+/gu, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/, "");
}

export function baseMediaSlug(item: {
  title: string;
  titleNative?: string | null;
  metadata?: Record<string, unknown> | null;
}): string {
  const romaji = typeof item.metadata?.romaji === "string" ? item.metadata.romaji : null;
  const candidate =
    slugify(item.title) ||
    (romaji ? slugify(romaji) : "") ||
    slugifyUnicode(item.title) ||
    (item.titleNative ? slugifyUnicode(item.titleNative) : "");
  return UUID_EXACT.test(candidate) ? "" : candidate;
}

export function titleSlug(item: Pick<Item, "title" | "metadata"> & { titleNative?: string | null }): string {
  return baseMediaSlug(item);
}

/** Canonical in-app path, e.g. /media/yotsuba-and or /media/0381acba-…. */
export function mediaPath(item: { id: string; slug?: string | null }): string {
  return item.slug ? `/media/${encodeURIComponent(item.slug)}` : `/media/${item.id}`;
}

/** Canonical public path, e.g. /titles/yotsuba-and or /titles/yotsuba-4d674a3a-…. */
export function titlePath(
  item: { id: string; slug?: string | null; title?: string; metadata?: Record<string, unknown> | null; titleNative?: string | null },
): string {
  if (item.slug) return `/titles/${encodeURIComponent(item.slug)}`;
  const slug = item.title ? baseMediaSlug({ title: item.title, titleNative: item.titleNative, metadata: item.metadata }) : "";
  return `/titles/${slug ? `${slug}-` : ""}${item.id}`;
}

/** The item id at the end of a /titles/ or /media/ param, whatever slug precedes it. */
export function parseTitleParam(param: string): string | null {
  return UUID_TAIL.exec(param)?.[1]?.toLowerCase() ?? null;
}
