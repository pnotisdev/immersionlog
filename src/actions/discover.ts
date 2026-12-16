"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { jitenDeckLinks, MEDIA_SOURCES, userDismissedMedia, userSavedFilters } from "@/db/schema";
import { catalogByKeys, type CatalogItem } from "@/lib/discover-catalog";
import { CATALOG_MEDIA, type CatalogMedium, filtersToQuery, isCatalogMedium, MEDIUM_LABELS, parseFilters } from "@/lib/discover-filters";
import { buildLadder } from "@/lib/discover-ladder";
import { importRateLimit } from "@/lib/import-rate-limit";
import { getKanjiProgress } from "@/lib/kanji-queries";
import { getCatalogViewer } from "@/lib/learner-picks";
import { upsertExternalItem } from "@/lib/media-upsert";
import { allowsAdult, nsfwModeOf } from "@/lib/nsfw";
import { getReadingMetrics } from "@/lib/progression-queries";
import { createRateLimiter } from "@/lib/rate-limit";
import { getT } from "@/lib/i18n/server";
import { requireUser } from "@/lib/session";
import { ImportError, importFromUrl } from "@/lib/sources";
import type { SearchResult } from "@/lib/sources/types";
import { mediaPath } from "@/lib/title-path";
import { createList } from "./lists";
import { openMediaFromSource } from "./library";
import type { ActionResult } from "./types";

const limiter = createRateLimiter({ limit: 60, windowMs: 60_000 });
const heavyLimiter = createRateLimiter({ limit: 20, windowMs: 60_000 });
const SLOW_DOWN = { ok: false, error: "That's a lot at once. Wait a moment and try again." } as const;

const tileSchema = z.object({ source: z.enum(MEDIA_SOURCES), sourceId: z.string().min(1).max(100) });

/** "Not interested": keeps the title off this member's personalized shelves. */
export async function dismissTitle(tile: Pick<SearchResult, "source" | "sourceId">): Promise<ActionResult> {
  const me = await requireUser();
  if (!limiter(me.id).allowed) return SLOW_DOWN;
  const t = tileSchema.safeParse(tile);
  if (!t.success) return { ok: false, error: "Unknown title" };
  const { source, sourceId } = t.data;
  let deckId: number | null = source === "jiten" && /^\d{1,9}$/.test(sourceId) ? Number(sourceId) : null;
  if (deckId == null) {
    const [link] = await db.select({ deckId: jitenDeckLinks.deckId }).from(jitenDeckLinks).where(and(eq(jitenDeckLinks.source, source), eq(jitenDeckLinks.sourceId, sourceId))).limit(1);
    deckId = link?.deckId ?? null;
  }
  await db.insert(userDismissedMedia).values({ userId: me.id, source, sourceId, deckId }).onConflictDoNothing();
  return { ok: true, data: undefined };
}

export async function undoDismiss(tile: Pick<SearchResult, "source" | "sourceId">): Promise<ActionResult> {
  const me = await requireUser();
  const t = tileSchema.safeParse(tile);
  if (!t.success) return { ok: false, error: "Unknown title" };
  await db
    .delete(userDismissedMedia)
    .where(and(eq(userDismissedMedia.userId, me.id), eq(userDismissedMedia.source, t.data.source), eq(userDismissedMedia.sourceId, t.data.sourceId)));
  return { ok: true, data: undefined };
}

export async function clearDismissedTitles(): Promise<ActionResult<{ cleared: number }>> {
  const me = await requireUser();
  const deleted = await db.delete(userDismissedMedia).where(eq(userDismissedMedia.userId, me.id)).returning({ sourceId: userDismissedMedia.sourceId });
  revalidatePath("/discover");
  revalidatePath("/settings");
  return { ok: true, data: { cleared: deleted.length } };
}

const MAX_SAVED_FILTERS = 30;

/** Saves under a name; the same name again replaces it. The page number isn't part of a filter. */
export async function saveFilter(input: { name: string; medium: string; query: string }): Promise<ActionResult<{ id: string }>> {
  const me = await requireUser();
  if (!limiter(me.id).allowed) return SLOW_DOWN;
  const name = String(input.name ?? "").trim().slice(0, 60);
  if (!name) return { ok: false, error: "Give it a name" };
  if (!isCatalogMedium(input.medium)) return { ok: false, error: "Unknown medium" };
  const defaultNsfw = allowsAdult(nsfwModeOf(me)) ? ("all" as const) : ("safe" as const);
  const query = filtersToQuery({ ...parseFilters(input.medium, new URLSearchParams(String(input.query ?? "").slice(0, 2000)), { defaultNsfw }), page: 1 }, { defaultNsfw });
  const exists = await db.$count(userSavedFilters, and(eq(userSavedFilters.userId, me.id), eq(userSavedFilters.name, name)));
  if (!exists && (await db.$count(userSavedFilters, eq(userSavedFilters.userId, me.id))) >= MAX_SAVED_FILTERS)
    return { ok: false, error: `You can save up to ${MAX_SAVED_FILTERS} filters. Delete one first.` };
  const [row] = await db
    .insert(userSavedFilters)
    .values({ userId: me.id, name, medium: input.medium, query })
    .onConflictDoUpdate({ target: [userSavedFilters.userId, userSavedFilters.name], set: { medium: input.medium, query, createdAt: new Date() } })
    .returning({ id: userSavedFilters.id });
  revalidatePath("/discover", "layout");
  return { ok: true, data: row };
}

export async function deleteSavedFilter(id: string): Promise<ActionResult> {
  const me = await requireUser();
  if (!z.string().uuid().safeParse(id).success) return { ok: false, error: "Not found" };
  await db.delete(userSavedFilters).where(and(eq(userSavedFilters.id, id), eq(userSavedFilters.userId, me.id)));
  revalidatePath("/discover", "layout");
  return { ok: true, data: undefined };
}

/** Opens the page for a pasted AniList/VNDB/MangaDex/BookWalker/Syosetu/… link without adding it to the library. */
export async function openMediaFromUrl(url: string): Promise<ActionResult<{ path: string; mediaItemId: string }>> {
  const me = await requireUser();
  const u = z.string().trim().min(8).max(2000).safeParse(url);
  if (!u.success) return { ok: false, error: "That doesn't look like a link." };
  if (!importRateLimit(me.id).allowed) return SLOW_DOWN;
  try {
    const { result } = await importFromUrl(u.data);
    if (result.metadata?.adult === true && !allowsAdult(nsfwModeOf(me))) return { ok: false, error: "That title is 18+. Turn on adult content in Settings to open it." };
    const item = await upsertExternalItem(db, result, me.id);
    return { ok: true, data: { path: mediaPath(item), mediaItemId: item.id } };
  } catch (err) {
    if (err instanceof ImportError) return { ok: false, error: err.message };
    console.error("[discover] import failed:", err);
    return { ok: false, error: "Import failed. Try again in a moment." };
  }
}

export interface CompareRow extends CatalogItem {
  /** At the viewer's own reading pace. Null without one, or without a character count. */
  hours: number | null;
}

export async function compareTitles(medium: string, keys: string[]): Promise<ActionResult<{ rows: CompareRow[]; kanjiKnown: number; sharedTags: string[] }>> {
  const me = await requireUser();
  if (!limiter(me.id).allowed) return SLOW_DOWN;
  const k = z.array(z.string().max(40)).min(2).max(4).safeParse(keys);
  if (!isCatalogMedium(medium) || !k.success) return { ok: false, error: "Pick two to four titles" };
  const [items, pace, kanji] = await Promise.all([
    catalogByKeys(medium, [...new Set(k.data)], { mode: nsfwModeOf(me) }),
    getReadingMetrics(me.id, new Date(0), new Date()),
    getKanjiProgress(me.id),
  ]);
  // Reading pace says nothing about how long an anime runs.
  const cph = medium === "anime" ? null : pace.charsPerHour;
  const shared = items.length > 1 ? items[0].tags.filter((t) => items.every((i) => i.tags.some((x) => x.toLowerCase() === t.toLowerCase()))) : [];
  return {
    ok: true,
    data: {
      rows: (await getT()).titles(items.map((i) => ({ ...i, hours: cph && i.characterCount ? i.characterCount / cph : null }))),
      kanjiKnown: kanji.length,
      sharedTags: shared.slice(0, 12),
    },
  };
}

const ladderSchema = z.object({
  medium: z.enum(CATALOG_MEDIA),
  start: z.number().min(0).max(5),
  tags: z.array(z.string().max(60)).max(5).default([]),
  seed: z.number().int().min(0).max(1000).default(0),
});

export async function makeLadder(input: z.input<typeof ladderSchema>): Promise<ActionResult<CatalogItem[]>> {
  const me = await requireUser();
  if (!heavyLimiter(me.id).allowed) return SLOW_DOWN;
  const o = ladderSchema.safeParse(input);
  if (!o.success) return { ok: false, error: "Invalid ladder" };
  return { ok: true, data: (await getT()).titles(await buildLadder(o.data, await getCatalogViewer(me))) };
}

/** Turns a generated ladder into a ranked list, easiest first. */
export async function saveLadderAsList(medium: CatalogMedium, steps: (Pick<SearchResult, "source" | "sourceId" | "mediaType"> & { difficulty: number | null })[]): Promise<ActionResult<{ slug: string }>> {
  const me = await requireUser();
  if (!heavyLimiter(me.id).allowed) return SLOW_DOWN;
  if (!isCatalogMedium(medium) || !Array.isArray(steps) || steps.length < 2 || steps.length > 12) return { ok: false, error: "Build a ladder first" };
  const ids: string[] = [];
  for (const s of steps) {
    const item = await openMediaFromSource(s);
    if (!item.ok) return item;
    ids.push(item.data.mediaItemId);
  }
  const span = steps.map((s) => s.difficulty).filter((d): d is number => typeof d === "number" && d >= 0 && d <= 5);
  const range = span.length > 1 ? `, ${Math.min(...span).toFixed(1)} to ${Math.max(...span).toFixed(1)}` : "";
  const res = await createList(
    { title: `${MEDIUM_LABELS[medium]} ladder${range}`, description: "Each title is a little harder than the one before, by Jiten.moe difficulty.", visibility: "private", isRanked: true, tags: [medium, "progression"] },
    ids,
  );
  return res.ok ? { ok: true, data: { slug: res.data.slug } } : res;
}
