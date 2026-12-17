import "server-only";
import { and, inArray, ne } from "drizzle-orm";
import type { Db } from "@/db";
import { mediaItems, type MediaSource, type MediaType } from "@/db/schema";
import { baseMediaSlug } from "./title-path";

const TYPE_SLUG_SUFFIX: Record<MediaType, string> = {
  anime: "anime",
  manga: "manga",
  light_novel: "ln",
  visual_novel: "vn",
  movie: "movie",
  series: "series",
  book: "book",
  graded_reader: "reader",
  youtube: "youtube",
  podcast: "podcast",
  drama_cd: "drama-cd",
  game: "game",
  vrchat: "vrchat",
  news: "news",
  other: "other",
  other_reading: "reading",
  other_listening: "listening",
};

export interface SlugCandidateInput {
  id?: string;
  title: string;
  titleNative?: string | null;
  type: MediaType;
  year?: number | null;
  source: MediaSource;
  metadata?: Record<string, unknown> | null;
  excludeId?: string;
}

/**
 * Generates a unique, human-readable slug for a media item using a single batch check.
 * Manual items always include a short id suffix so they never squat on a canonical slug
 * needed by a shared external item.
 */
export async function generateUniqueSlug(database: Db, input: SlugCandidateInput): Promise<string> {
  const base = baseMediaSlug(input);
  const typeSuffix = TYPE_SLUG_SUFFIX[input.type] ?? "media";
  const short = (input.id ?? crypto.randomUUID()).replace(/-/g, "").slice(0, 8).toLowerCase();
  const fallbackRand = () => crypto.randomUUID().replace(/-/g, "").slice(0, 8).toLowerCase();

  const rawCandidates =
    input.source === "manual"
      ? [base ? `${base}-${short}` : `${typeSuffix}-${short}`, `${base || typeSuffix}-${fallbackRand()}`]
      : [
          base,
          base ? `${base}-${typeSuffix}` : "",
          base && input.year ? `${base}-${input.year}` : "",
          base && input.year ? `${base}-${typeSuffix}-${input.year}` : "",
          base ? `${base}-${short}` : `${typeSuffix}-${short}`,
          `${base || typeSuffix}-${fallbackRand()}`,
        ];

  const candidates = [...new Set(rawCandidates.filter(Boolean))];
  const takenRows = await database
    .select({ slug: mediaItems.slug })
    .from(mediaItems)
    .where(and(inArray(mediaItems.slug, candidates), input.excludeId ? ne(mediaItems.id, input.excludeId) : undefined));

  const taken = new Set(takenRows.map((r) => r.slug).filter((s): s is string => !!s));
  for (const c of candidates) {
    if (!taken.has(c)) return c;
  }
  return `${base || typeSuffix}-${fallbackRand()}`;
}
