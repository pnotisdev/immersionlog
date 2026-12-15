"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { ENTRY_STATUSES, MEDIA_TYPES, mediaItems, mediaLists } from "@/db/schema";
import { isAdmin } from "@/lib/admin";
import { exploreLists, myLists, myListsFor } from "@/lib/list-queries";
import {
  addCommentFor,
  addItemsFor,
  bulkAddFor,
  cloneListFor,
  createListFor,
  deleteCommentFor,
  deleteListFor,
  type LibraryFilter,
  type ListActor,
  planListFor,
  proposeListFor,
  removeItemFor,
  reorderFor,
  toggleBookmarkFor,
  toggleLikeFor,
  updateListFor,
  updateNoteFor,
} from "@/lib/list-service";
import { listPath, type ListInput } from "@/lib/lists";
import { nsfwModeOf } from "@/lib/nsfw";
import { createRateLimiter } from "@/lib/rate-limit";
import { requireUser } from "@/lib/session";
import type { SearchResult } from "@/lib/sources/types";
import { openMediaFromSource } from "./library";
import type { ActionResult } from "./types";

// Editing a list is many small saves in a row; making lists and commenting isn't.
const editLimiter = createRateLimiter({ limit: 120, windowMs: 60_000 });
const createLimiter = createRateLimiter({ limit: 10, windowMs: 60_000 });
const reactLimiter = createRateLimiter({ limit: 60, windowMs: 60_000 });
const commentLimiter = createRateLimiter({ limit: 10, windowMs: 60_000 });
const SLOW_DOWN = { ok: false, error: "That's a lot at once. Wait a moment and try again." } as const;

async function actor(): Promise<ListActor> {
  const me = await requireUser();
  return { id: me.id, isAdmin: isAdmin(me), mode: nsfwModeOf(me) };
}

async function refresh(slugOrId?: string) {
  revalidatePath("/lists");
  revalidatePath("/discover");
  if (!slugOrId) {
    revalidatePath("/lists/[slug]", "page");
    return;
  }
  const slug = /^[0-9a-f-]{36}$/i.test(slugOrId)
    ? (await db.query.mediaLists.findFirst({ where: eq(mediaLists.id, slugOrId), columns: { slug: true } }))?.slug
    : slugOrId;
  if (slug) {
    revalidatePath(listPath(slug));
    revalidatePath(`${listPath(slug)}/edit`);
  } else {
    revalidatePath("/lists/[slug]", "page");
  }
}

export async function createList(input: ListInput, mediaItemIds: string[] = []): Promise<ActionResult<{ id: string; slug: string }>> {
  const me = await actor();
  if (!createLimiter(me.id).allowed) return SLOW_DOWN;
  const res = await createListFor(db, me.id, input);
  if (res.ok && mediaItemIds.length) await addItemsFor(db, me.id, res.data.id, mediaItemIds);
  if (res.ok) {
    await refresh(res.data.slug);
    revalidatePath("/u", "layout");
  }
  return res;
}

export async function updateList(listId: string, input: ListInput): Promise<ActionResult<{ slug: string; isNsfw: boolean }>> {
  const me = await actor();
  if (!editLimiter(me.id).allowed) return SLOW_DOWN;
  const res = await updateListFor(db, me.id, listId, input);
  if (res.ok) {
    await refresh(res.data.slug);
    revalidatePath("/u", "layout");
  }
  return res;
}

export async function deleteList(listId: string): Promise<ActionResult> {
  const me = await actor();
  const res = await deleteListFor(db, me.id, listId);
  if (res.ok) {
    await refresh();
    revalidatePath("/u", "layout");
  }
  return res;
}

/** A title already in the database, or a search hit / Discover tile the server looks up itself. */
export type ListTarget = { mediaItemId: string } | Pick<SearchResult, "source" | "sourceId" | "mediaType">;

async function resolveTarget(target: ListTarget): Promise<ActionResult<{ mediaItemId: string }>> {
  if ("mediaItemId" in target) return { ok: true, data: { mediaItemId: target.mediaItemId } };
  return openMediaFromSource({ source: target.source, sourceId: target.sourceId, mediaType: target.mediaType });
}

export async function addListItem(listId: string, target: ListTarget): Promise<ActionResult<{ mediaItemId: string; added: number; itemCount: number; isNsfw: boolean }>> {
  const me = await actor();
  if (!editLimiter(me.id).allowed) return SLOW_DOWN;
  const item = await resolveTarget(target);
  if (!item.ok) return item;
  const res = await addItemsFor(db, me.id, listId, [item.data.mediaItemId]);
  if (!res.ok) return res;
  await refresh(listId);
  return { ok: true, data: { mediaItemId: item.data.mediaItemId, ...res.data } };
}

export async function removeListItem(listId: string, mediaItemId: string): Promise<ActionResult<{ itemCount: number }>> {
  const me = await actor();
  if (!editLimiter(me.id).allowed) return SLOW_DOWN;
  const res = await removeItemFor(db, me.id, listId, mediaItemId);
  if (res.ok) await refresh(listId);
  return res;
}

export async function updateListItemNote(itemId: string, note: string): Promise<ActionResult> {
  const me = await actor();
  if (!editLimiter(me.id).allowed) return SLOW_DOWN;
  const res = await updateNoteFor(db, me.id, itemId, String(note));
  if (res.ok) await refresh();
  return res;
}

export async function reorderListItems(listId: string, orderedItemIds: string[]): Promise<ActionResult> {
  const me = await actor();
  if (!editLimiter(me.id).allowed) return SLOW_DOWN;
  const ids = z.array(z.string().uuid()).max(1000).safeParse(orderedItemIds);
  if (!ids.success) return { ok: false, error: "Invalid order" };
  const res = await reorderFor(db, me.id, listId, ids.data);
  if (res.ok) await refresh(listId);
  return res;
}

const libraryFilterSchema = z.object({
  status: z.enum(ENTRY_STATUSES).optional(),
  type: z.enum(MEDIA_TYPES).optional(),
  minRating: z.number().int().min(1).max(10).optional(),
});

export async function bulkAddFromLibrary(listId: string, filter: LibraryFilter): Promise<ActionResult<{ added: number; itemCount: number }>> {
  const me = await actor();
  if (!createLimiter(me.id).allowed) return SLOW_DOWN;
  const f = libraryFilterSchema.safeParse(filter);
  if (!f.success) return { ok: false, error: "Invalid filter" };
  const res = await bulkAddFor(db, me.id, listId, f.data);
  if (res.ok) await refresh(listId);
  return res;
}

export async function toggleListLike(listId: string): Promise<ActionResult<{ on: boolean; count: number }>> {
  const me = await actor();
  if (!reactLimiter(me.id).allowed) return SLOW_DOWN;
  const res = await toggleLikeFor(db, me, listId);
  if (res.ok) await refresh(listId);
  return res;
}

export async function toggleListBookmark(listId: string): Promise<ActionResult<{ on: boolean; count: number }>> {
  const me = await actor();
  if (!reactLimiter(me.id).allowed) return SLOW_DOWN;
  const res = await toggleBookmarkFor(db, me, listId);
  if (res.ok) await refresh(listId);
  return res;
}

export async function addListComment(listId: string, input: { body: string; hasSpoiler?: boolean; parentId?: string | null }): Promise<ActionResult<{ id: string; parentId: string | null; createdAt: string }>> {
  const me = await actor();
  if (!commentLimiter(me.id).allowed) return SLOW_DOWN;
  const res = await addCommentFor(db, me, listId, { body: String(input.body ?? ""), hasSpoiler: input.hasSpoiler, parentId: input.parentId });
  if (!res.ok) return res;
  await refresh(listId);
  return { ok: true, data: { ...res.data, createdAt: res.data.createdAt.toISOString() } };
}

export async function deleteListComment(commentId: string): Promise<ActionResult> {
  const me = await actor();
  const res = await deleteCommentFor(db, me, commentId);
  if (res.ok) await refresh();
  return res;
}

export async function addListToPlanning(listId: string): Promise<ActionResult<{ added: number; remaining: number }>> {
  const me = await actor();
  if (!createLimiter(me.id).allowed) return SLOW_DOWN;
  const res = await planListFor(db, me, listId);
  if (res.ok) {
    revalidatePath("/library");
    revalidatePath("/dashboard");
    await refresh(listId);
  }
  return res;
}

export async function cloneList(listId: string): Promise<ActionResult<{ id: string; slug: string }>> {
  const me = await actor();
  if (!createLimiter(me.id).allowed) return SLOW_DOWN;
  const res = await cloneListFor(db, me, listId);
  if (res.ok) await refresh(res.data.slug);
  return res;
}

/** For the "add to list" menu. Looks the title up only locally: opening a menu must not import anything. */
export async function getMyListsFor(target: ListTarget): Promise<ActionResult<{ lists: Awaited<ReturnType<typeof myListsFor>>; mediaItemId: string | null }>> {
  const me = await actor();
  let id: string | null = null;
  if ("mediaItemId" in target) id = z.string().uuid().safeParse(target.mediaItemId).success ? target.mediaItemId : null;
  else if (typeof target.sourceId === "string") {
    const item = await db.query.mediaItems.findFirst({ where: and(eq(mediaItems.source, target.source), eq(mediaItems.sourceId, target.sourceId)), columns: { id: true } });
    id = item?.id ?? null;
  }
  return { ok: true, data: { lists: await myListsFor(me.id, id), mediaItemId: id } };
}

/** Lists to pick from in a club's "propose" dialog: your own, then popular public ones. */
export async function searchListsForClub(q: string): Promise<ActionResult<{ id: string; title: string; owner: string; itemCount: number }[]>> {
  const me = await actor();
  const term = String(q ?? "").trim().slice(0, 100);
  const [mine, found] = await Promise.all([myLists(me.id), exploreLists({ id: me.id, mode: "safe" }, { q: term, limit: 15 })]);
  const own = mine.filter((l) => !l.isNsfw && l.itemCount > 0 && l.title.toLowerCase().includes(term.toLowerCase())).slice(0, 10);
  const seen = new Set(own.map((l) => l.id));
  return {
    ok: true,
    data: [...own, ...found.lists.filter((l) => !seen.has(l.id))].map((l) => ({ id: l.id, title: l.title, owner: l.owner.id === me.id ? "you" : l.owner.name, itemCount: l.itemCount })),
  };
}

export async function proposeListToClub(clubId: string, listId: string): Promise<ActionResult<{ added: number }>> {
  const me = await actor();
  if (!createLimiter(me.id).allowed) return SLOW_DOWN;
  const res = await proposeListFor(db, me, clubId, listId);
  if (res.ok) revalidatePath(`/clubs/${clubId}`);
  return res;
}
