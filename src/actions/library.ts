"use server";

import { and, eq, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { ENTRY_STATUSES, MEDIA_TYPES, UNITS, libraryEntries, mediaItems, type MediaType } from "@/db/schema";
import { canEditItemTotal, httpsUrl } from "@/lib/item-access";
import { MEDIA_TYPE_META, SOURCE_LABELS } from "@/lib/media";
import { generateUniqueSlug } from "@/lib/media-slug";
import { ensureEntry, upsertExternalItem } from "@/lib/media-upsert";
import { requireUser } from "@/lib/session";
import { type LookupSource, lookupExternal } from "@/lib/sources";
import type { SearchResult } from "@/lib/sources/types";
import type { ActionResult } from "./types";

// Only sources with a search API. The client says which hit it picked; the row itself
// is re-read from the source by id (lookupExternal), so nothing a client sends ends up
// in a shared media row.
const SEARCH_SOURCES = ["anilist", "vndb", "tmdb", "google_books", "ndl", "jiten", "youtube", "syosetu", "jikan"] as const satisfies readonly LookupSource[];

const pickedHitSchema = z.object({
  source: z.enum(SEARCH_SOURCES),
  sourceId: z.string().min(1).max(100),
  mediaType: z.enum(MEDIA_TYPES),
});

/** Put a search hit (search box, Discover tile) in the user's library, creating the shared item if needed. */
export async function addFromSearch(
  // Typed wide for callers; only source, sourceId and mediaType are read.
  input: Pick<SearchResult, "source" | "sourceId" | "mediaType">,
  status: (typeof ENTRY_STATUSES)[number] = "planning",
): Promise<ActionResult<{ mediaItemId: string; slug: string | null; mediaType: MediaType }>> {
  const user = await requireUser();
  const parsed = pickedHitSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid search result" };
  const { source, sourceId, mediaType } = parsed.data;

  // Already known: no need to ask the source again.
  const existing = await db.query.mediaItems.findFirst({
    where: and(eq(mediaItems.source, source), eq(mediaItems.sourceId, sourceId)),
  });
  let itemId = existing?.id;
  let itemSlug = existing?.slug ?? null;
  let type = existing?.type ?? mediaType;
  let unit = existing ? (existing.totalUnit ?? MEDIA_TYPE_META[existing.type].defaultUnit) : null;
  if (existing && !itemSlug) {
    itemSlug = await generateUniqueSlug(db, { ...existing, excludeId: existing.id });
    await db.update(mediaItems).set({ slug: itemSlug }).where(and(eq(mediaItems.id, existing.id), sql`${mediaItems.slug} is null`));
  }
  if (!existing) {
    let r: SearchResult | null;
    try {
      r = await lookupExternal(source, sourceId, mediaType);
    } catch (err) {
      console.warn("[library] lookup failed:", source, sourceId, err instanceof Error ? err.message : err);
      return { ok: false, error: `Couldn't reach ${SOURCE_LABELS[source]}. Try again in a moment.` };
    }
    if (!r) return { ok: false, error: `${SOURCE_LABELS[source]} doesn't have that title any more.` };
    const upserted = await upsertExternalItem(db, r, user.id);
    itemId = upserted.id;
    itemSlug = upserted.slug;
    type = r.mediaType;
    unit = r.totalUnit ?? MEDIA_TYPE_META[r.mediaType].defaultUnit;
  }

  await ensureEntry(db, user.id, itemId!, status, unit);
  revalidatePath("/", "layout");
  return { ok: true, data: { mediaItemId: itemId!, slug: itemSlug, mediaType: type } };
}

/**
 * Resolve an external search result into a shared media item row without adding it to the
 * signed-in user's library, used by Discover tiles, Spotlight, and guide recommendations to open `/media/[id]`.
 */
export async function openMediaFromSource(
  input: Pick<SearchResult, "source" | "sourceId" | "mediaType">,
): Promise<ActionResult<{ mediaItemId: string; slug: string | null }>> {
  const user = await requireUser();
  const parsed = pickedHitSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid search result" };
  const { source, sourceId, mediaType } = parsed.data;

  const existing = await db.query.mediaItems.findFirst({
    where: and(eq(mediaItems.source, source), eq(mediaItems.sourceId, sourceId)),
  });
  if (existing) {
    let itemSlug = existing.slug;
    if (!itemSlug) {
      itemSlug = await generateUniqueSlug(db, { ...existing, excludeId: existing.id });
      await db.update(mediaItems).set({ slug: itemSlug }).where(and(eq(mediaItems.id, existing.id), sql`${mediaItems.slug} is null`));
    }
    return { ok: true, data: { mediaItemId: existing.id, slug: itemSlug } };
  }

  let r: SearchResult | null;
  try {
    r = await lookupExternal(source, sourceId, mediaType);
  } catch (err) {
    console.warn("[library] lookup failed:", source, sourceId, err instanceof Error ? err.message : err);
    return { ok: false, error: `Couldn't reach ${SOURCE_LABELS[source]}. Try again in a moment.` };
  }
  if (!r) return { ok: false, error: `${SOURCE_LABELS[source]} doesn't have that title any more.` };

  const item = await upsertExternalItem(db, r, user.id);
  return { ok: true, data: { mediaItemId: item.id, slug: item.slug } };
}

const manualSchema = z.object({
  type: z.enum(MEDIA_TYPES),
  title: z.string().trim().min(1).max(500),
  titleNative: z.string().trim().max(500).optional().or(z.literal("")),
  coverUrl: httpsUrl.optional().or(z.literal("")),
  year: z.coerce.number().int().min(1800).max(2200).optional().or(z.literal("")),
  totalAmount: z.coerce.number().int().positive().optional().or(z.literal("")),
  totalUnit: z.enum(UNITS).optional().or(z.literal("")),
  status: z.enum(ENTRY_STATUSES).default("planning"),
});

export async function addManual(input: z.infer<typeof manualSchema>): Promise<ActionResult<{ mediaItemId: string; slug: string | null }>> {
  const user = await requireUser();
  const parsed = manualSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };
  const v = parsed.data;

  const year = v.year === "" || v.year === undefined ? null : v.year;
  const slug = await generateUniqueSlug(db, {
    title: v.title,
    titleNative: v.titleNative || null,
    type: v.type,
    year,
    source: "manual",
  });

  const [item] = await db
    .insert(mediaItems)
    .values({
      slug,
      type: v.type,
      title: v.title,
      titleNative: v.titleNative || null,
      coverUrl: v.coverUrl || null,
      year,
      totalAmount: v.totalAmount === "" || v.totalAmount === undefined ? null : v.totalAmount,
      totalUnit: v.totalUnit || null,
      source: "manual",
      createdBy: user.id,
    })
    .returning({ id: mediaItems.id, slug: mediaItems.slug });

  await ensureEntry(db, user.id, item.id, v.status, v.totalUnit || MEDIA_TYPE_META[v.type].defaultUnit);
  revalidatePath("/", "layout");
  return { ok: true, data: { mediaItemId: item.id, slug: item.slug } };
}

const entryPatchSchema = z.object({
  status: z.enum(ENTRY_STATUSES).optional(),
  progress: z.coerce.number().int().min(0).optional(),
  progressUnit: z.enum(UNITS).nullable().optional(),
  rating: z.coerce.number().int().min(1).max(10).nullable().optional(),
  notes: z.string().max(5000).nullable().optional(),
  startedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  finishedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
});

export async function updateEntry(mediaItemId: string, patch: z.infer<typeof entryPatchSchema>): Promise<ActionResult> {
  const user = await requireUser();
  const parsed = entryPatchSchema.safeParse(patch);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };
  const p = parsed.data;

  const existing = await db.query.libraryEntries.findFirst({
    where: and(eq(libraryEntries.userId, user.id), eq(libraryEntries.mediaItemId, mediaItemId)),
  });
  if (!existing) return { ok: false, error: "Not in your library" };

  const today = new Date().toISOString().slice(0, 10);
  const set: Partial<typeof libraryEntries.$inferInsert> = { ...p, updatedAt: new Date() };
  // Never let progress exceed a known total in the same unit.
  const item = await db.query.mediaItems.findFirst({ where: eq(mediaItems.id, mediaItemId) });
  const unit = p.progressUnit === undefined ? existing.progressUnit : p.progressUnit;
  if (set.progress !== undefined && item?.totalAmount && item.totalUnit === unit) {
    set.progress = Math.min(set.progress, item.totalAmount);
  }
  // Auto-stamp start/finish dates on status transitions unless explicitly provided.
  if (p.status === "active" && !existing.startedAt && p.startedAt === undefined) set.startedAt = today;
  if (p.status === "finished" && !existing.finishedAt && p.finishedAt === undefined) set.finishedAt = today;

  await db.update(libraryEntries).set(set).where(eq(libraryEntries.id, existing.id));
  revalidatePath("/", "layout");
  return { ok: true, data: undefined };
}

export async function removeEntry(mediaItemId: string): Promise<ActionResult> {
  const user = await requireUser();
  await db
    .delete(libraryEntries)
    .where(and(eq(libraryEntries.userId, user.id), eq(libraryEntries.mediaItemId, mediaItemId)));
  revalidatePath("/", "layout");
  return { ok: true, data: undefined };
}

const itemPatchSchema = z.object({
  title: z.string().trim().min(1).max(500).optional(),
  titleNative: z.string().trim().max(500).nullable().optional(),
  coverUrl: httpsUrl.nullable().optional().or(z.literal("")),
  totalAmount: z.coerce.number().int().positive().nullable().optional(),
  totalUnit: z.enum(UNITS).nullable().optional(),
});

/** Edit fields on a media item. Manual items: only by their creator. External items: only the total length (metadata is often missing). */
export async function updateMediaItem(id: string, patch: z.infer<typeof itemPatchSchema>): Promise<ActionResult> {
  const user = await requireUser();
  if (!z.string().uuid().safeParse(id).success) return { ok: false, error: "Not found" };
  const parsed = itemPatchSchema.safeParse(patch);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };
  const item = await db.query.mediaItems.findFirst({ where: eq(mediaItems.id, id) });
  if (!item) return { ok: false, error: "Not found" };

  const p = parsed.data;
  const isOwnerOfManual = item.source === "manual" && item.createdBy === user.id;
  const set: Partial<typeof mediaItems.$inferInsert> = {};
  // The media page only offers these when allowed; enforce the same rule here.
  if (p.totalAmount !== undefined || p.totalUnit !== undefined) {
    if (!canEditItemTotal(item, user.id)) return { ok: false, error: "This title's length can't be changed" };
    if (p.totalAmount !== undefined) set.totalAmount = p.totalAmount;
    if (p.totalUnit !== undefined) set.totalUnit = p.totalUnit;
  }
  if (isOwnerOfManual) {
    if (p.title !== undefined) set.title = p.title;
    if (p.titleNative !== undefined) set.titleNative = p.titleNative;
    if (p.coverUrl !== undefined) set.coverUrl = p.coverUrl || null;
  }
  if (Object.keys(set).length === 0) return { ok: true, data: undefined };

  await db.update(mediaItems).set(set).where(eq(mediaItems.id, id));
  // Keep entries' progress unit in sync when the total unit is first set.
  if (set.totalUnit) {
    await db
      .update(libraryEntries)
      .set({ progressUnit: set.totalUnit })
      .where(and(eq(libraryEntries.mediaItemId, id), eq(libraryEntries.userId, user.id), sql`${libraryEntries.progressUnit} is null`));
  }
  revalidatePath("/", "layout");
  return { ok: true, data: undefined };
}

/** Add an already-existing media item (e.g. one another user added) to this user's library. */
export async function addExistingToLibrary(mediaItemId: string): Promise<ActionResult> {
  const user = await requireUser();
  if (!z.string().uuid().safeParse(mediaItemId).success) return { ok: false, error: "Not found" };
  const item = await db.query.mediaItems.findFirst({ where: eq(mediaItems.id, mediaItemId) });
  if (!item) return { ok: false, error: "Not found" };
  await ensureEntry(db, user.id, item.id, "planning", item.totalUnit ?? MEDIA_TYPE_META[item.type].defaultUnit);
  revalidatePath("/", "layout");
  return { ok: true, data: undefined };
}
