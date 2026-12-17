import type { MediaType } from "@/db/schema";

/**
 * Charts colour by media *category*, not by raw media type: there are sixteen types
 * and only eight colours that stay distinguishable for colour-blind readers, so the
 * types fold into eight fixed categories, each with one fixed colour (the --d-*
 * tokens in globals.css). A category keeps its colour whatever else is on screen —
 * colour follows the entity, never its rank.
 *
 * CATEGORY_ORDER is the validated slot order of that palette and is the order stacks
 * are drawn in, so neighbouring segments are always a pair that was checked for
 * colour-blind separation. Don't reorder it.
 */
export type Category = "audio" | "manga" | "vn" | "ln" | "book" | "video" | "anime" | "other";

export const CATEGORY_ORDER: Category[] = ["audio", "manga", "vn", "ln", "book", "video", "anime", "other"];

export interface CategoryMeta {
  label: string;
  /** CSS colour value, for SVG fills and inline styles. */
  color: string;
  /** Tailwind background class, for swatches and bars. */
  bg: string;
}

export const CATEGORY_META: Record<Category, CategoryMeta> = {
  audio: { label: "Podcasts & audio", color: "var(--d-audio)", bg: "bg-d-audio" },
  manga: { label: "Manga", color: "var(--d-manga)", bg: "bg-d-manga" },
  vn: { label: "Visual novels", color: "var(--d-vn)", bg: "bg-d-vn" },
  ln: { label: "Light novels", color: "var(--d-ln)", bg: "bg-d-ln" },
  book: { label: "Books & reading", color: "var(--d-book)", bg: "bg-d-book" },
  video: { label: "Video & TV", color: "var(--d-video)", bg: "bg-d-video" },
  anime: { label: "Anime", color: "var(--d-anime)", bg: "bg-d-anime" },
  other: { label: "Games & other", color: "var(--d-other)", bg: "bg-d-other" },
};

const TYPE_CATEGORY: Record<MediaType, Category> = {
  anime: "anime",
  manga: "manga",
  light_novel: "ln",
  visual_novel: "vn",
  movie: "video",
  series: "video",
  youtube: "video",
  book: "book",
  graded_reader: "book",
  news: "book",
  other_reading: "book",
  podcast: "audio",
  drama_cd: "audio",
  other_listening: "audio",
  vrchat: "audio",
  game: "other",
  other: "other",
};

export function categoryOf(type: MediaType): Category {
  return TYPE_CATEGORY[type] ?? "other";
}

export function typeColor(type: MediaType): string {
  return CATEGORY_META[categoryOf(type)].color;
}

export function typeBg(type: MediaType): string {
  return CATEGORY_META[categoryOf(type)].bg;
}

export function parseCategory(v: string | undefined | null): Category | null {
  return v && (CATEGORY_ORDER as string[]).includes(v) ? (v as Category) : null;
}

/** Every media type in a category, for filtering queries by category. */
export function typesInCategory(category: Category): MediaType[] {
  return (Object.keys(TYPE_CATEGORY) as MediaType[]).filter((t) => TYPE_CATEGORY[t] === category);
}
