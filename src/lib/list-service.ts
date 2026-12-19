/**
 * Writes for community lists. Every function takes the acting user's id and checks what
 * that user may do; src/actions/lists.ts adds sessions, rate limits and revalidation.
 */
import "server-only";
import { randomBytes } from "node:crypto";
import { and, asc, eq, inArray, isNotNull, ne, notInArray, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db";
import {
  clubMembers,
  clubPicks,
  type EntryStatus,
  LIST_VISIBILITIES,
  libraryEntries,
  mediaItems,
  mediaListBookmarks,
  mediaListComments,
  mediaListItems,
  mediaListLikes,
  mediaLists,
  type MediaType,
  user,
} from "@/db/schema";
import type { ActionResult } from "@/actions/types";
import { LIST_COMMENT_MAX, LIST_ITEMS_MAX, LIST_NOTE_MAX, LIST_SECTION_MAX, LIST_DESCRIPTION_MAX, LIST_TAGS_MAX, LIST_TITLE_MAX, type ListInput, LISTS_PER_USER_MAX, listTag, PLAN_BATCH } from "@/lib/lists";
import { MEDIA_TYPE_META } from "@/lib/media";
import { ensureEntry } from "@/lib/media-upsert";
import { allowsAdult, type NsfwMode } from "@/lib/nsfw";
import { slugify, slugifyUnicode } from "@/lib/title-path";

const listInputSchema = z.object({
  title: z.string().trim().min(2, "Give the list a title").max(LIST_TITLE_MAX),
  description: z.string().trim().max(LIST_DESCRIPTION_MAX).default(""),
  visibility: z.enum(LIST_VISIBILITIES).default("public"),
  isRanked: z.boolean().default(true),
  isNsfw: z.boolean().default(false),
  tags: z
    .array(z.string().max(60))
    .max(30)
    .default([])
    .transform((tags) => [...new Set(tags.map(listTag).filter(Boolean))].slice(0, LIST_TAGS_MAX)),
});

export type List = typeof mediaLists.$inferSelect;
export interface ListActor {
  id: string;
  isAdmin?: boolean;
  mode: NsfwMode;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NOT_FOUND = { ok: false, error: "List not found" } as const;
const ok = <T>(data: T) => ({ ok: true, data }) as const;
const done = { ok: true, data: undefined } as const;

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

/** "beginner-manga-ladder-a3f2". The suffix keeps renamed and same-named lists apart. */
export function newListSlug(title: string): string {
  const name = (slugify(title) || slugifyUnicode(title) || "list").slice(0, 60).replace(/-+$/, "");
  return `${name}-${randomBytes(3).toString("hex")}`;
}

async function ownList(db: Db | Tx, listId: string, userId: string): Promise<List | null> {
  if (!UUID.test(listId)) return null;
  const [list] = await db.select().from(mediaLists).where(and(eq(mediaLists.id, listId), eq(mediaLists.userId, userId)));
  return list ?? null;
}

/**
 * May this person open the list at all? Private and moderated lists don't exist for others,
 * nor do lists of members who turned their profile off or were banned. The adult gate is
 * separate: the page shows it instead of pretending the list isn't there.
 */
export function canView(list: Pick<List, "userId" | "visibility" | "hidden">, owner: { publicProfile: boolean; banned: boolean }, actor: { id: string; isAdmin?: boolean } | null): boolean {
  if (actor && actor.id === list.userId) return true;
  if (list.visibility === "private") return false;
  if (actor?.isAdmin) return true;
  return !list.hidden && owner.publicProfile && !owner.banned;
}

/** A list the actor may open and interact with, or null. 18+ lists need 18+ titles turned on. */
export async function viewableList(db: Db | Tx, listId: string, actor: ListActor): Promise<List | null> {
  if (!UUID.test(listId)) return null;
  const [row] = await db
    .select({ list: mediaLists, publicProfile: user.publicProfile, banned: user.banned })
    .from(mediaLists)
    .innerJoin(user, eq(user.id, mediaLists.userId))
    .where(eq(mediaLists.id, listId));
  if (!row || !canView(row.list, row, actor)) return null;
  if (row.list.isNsfw && row.list.userId !== actor.id && !allowsAdult(actor.mode)) return null;
  return row.list;
}

const adultItem = sql`${mediaItems.metadata}->>'adult' = 'true'`;

/** Recount after items changed. An 18+ title flags the list; only the owner's edit can clear the flag. */
async function touchItems(tx: Tx, listId: string): Promise<{ itemCount: number; isNsfw: boolean }> {
  const [c] = await tx
    .select({ n: sql<number>`count(*)`.mapWith(Number), adult: sql<number>`count(*) filter (where ${adultItem})`.mapWith(Number) })
    .from(mediaListItems)
    .innerJoin(mediaItems, eq(mediaItems.id, mediaListItems.mediaItemId))
    .where(eq(mediaListItems.listId, listId));
  const [list] = await tx
    .update(mediaLists)
    .set({ itemCount: c.n, updatedAt: new Date(), ...(c.adult > 0 ? { isNsfw: true } : {}) })
    .where(eq(mediaLists.id, listId))
    .returning({ itemCount: mediaLists.itemCount, isNsfw: mediaLists.isNsfw });
  return list;
}

export async function createListFor(db: Db, userId: string, input: ListInput): Promise<ActionResult<{ id: string; slug: string }>> {
  const parsed = listInputSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };
  const count = await db.$count(mediaLists, eq(mediaLists.userId, userId));
  if (count >= LISTS_PER_USER_MAX) return { ok: false, error: `You can have at most ${LISTS_PER_USER_MAX} lists.` };
  const { description, ...v } = parsed.data;
  const [list] = await db
    .insert(mediaLists)
    .values({ ...v, description: description || null, userId, slug: newListSlug(v.title) })
    .returning({ id: mediaLists.id, slug: mediaLists.slug });
  return ok(list);
}

/** The slug stays as it was: links people shared keep working. */
export async function updateListFor(db: Db, userId: string, listId: string, input: ListInput): Promise<ActionResult<{ slug: string; isNsfw: boolean }>> {
  const parsed = listInputSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };
  return db.transaction(async (tx) => {
    if (!(await ownList(tx, listId, userId))) return NOT_FOUND;
    const { description, ...v } = parsed.data;
    const [list] = await tx.update(mediaLists).set({ ...v, description: description || null }).where(eq(mediaLists.id, listId)).returning({ slug: mediaLists.slug });
    const { isNsfw } = await touchItems(tx, listId);
    return ok({ slug: list.slug, isNsfw });
  });
}

export async function deleteListFor(db: Db, userId: string, listId: string): Promise<ActionResult> {
  if (!(await ownList(db, listId, userId))) return NOT_FOUND;
  await db.delete(mediaLists).where(eq(mediaLists.id, listId));
  return done;
}

// --- Items -------------------------------------------------------------------------------

/**
 * Append titles at the end, skipping ones already there. Manual items are refused: they
 * belong to whoever typed them in and never appear on a shared page.
 */
async function appendItems(tx: Tx, listId: string, mediaItemIds: string[], notes?: Map<string, string | null>, sections?: Map<string, string | null>) {
  // Locked, so two adds at once can't hand out the same position or pass the size cap together.
  await tx.select({ id: mediaLists.id }).from(mediaLists).where(eq(mediaLists.id, listId)).for("update");
  const ids = [...new Set(mediaItemIds)];
  const [existing, shared] = await Promise.all([
    tx.select({ id: mediaListItems.mediaItemId, position: mediaListItems.position }).from(mediaListItems).where(eq(mediaListItems.listId, listId)),
    ids.length ? tx.select({ id: mediaItems.id }).from(mediaItems).where(and(inArray(mediaItems.id, ids), ne(mediaItems.source, "manual"))) : [],
  ]);
  const have = new Set(existing.map((e) => e.id));
  const allowed = new Set(shared.map((s) => s.id));
  const fresh = ids.filter((id) => allowed.has(id) && !have.has(id)).slice(0, Math.max(0, LIST_ITEMS_MAX - existing.length));
  const next = existing.reduce((max, e) => Math.max(max, e.position + 1), 0);
  if (fresh.length) {
    await tx.insert(mediaListItems).values(fresh.map((mediaItemId, i) => ({ listId, mediaItemId, position: next + i, note: notes?.get(mediaItemId) ?? null, section: sections?.get(mediaItemId) ?? null })));
  }
  const counts = await touchItems(tx, listId);
  return { added: fresh.length, alreadyThere: ids.filter((id) => have.has(id)).length, full: existing.length + fresh.length >= LIST_ITEMS_MAX, ...counts };
}

export async function addItemsFor(
  db: Db,
  userId: string,
  listId: string,
  mediaItemIds: string[],
  notes?: Map<string, string>,
  sections?: Map<string, string>,
): Promise<ActionResult<{ added: number; itemCount: number; isNsfw: boolean }>> {
  if (!mediaItemIds.length || mediaItemIds.some((id) => !UUID.test(id))) return { ok: false, error: "Title not found" };
  if (notes && [...notes.values()].some((n) => n.length > LIST_NOTE_MAX)) return { ok: false, error: `Notes are at most ${LIST_NOTE_MAX} characters` };
  if (sections && [...sections.values()].some((n) => n.length > LIST_SECTION_MAX)) return { ok: false, error: `Section headings are at most ${LIST_SECTION_MAX} characters` };
  return db.transaction(async (tx) => {
    if (!(await ownList(tx, listId, userId))) return NOT_FOUND;
    const r = await appendItems(tx, listId, mediaItemIds, notes, sections);
    if (!r.added && !r.alreadyThere) return { ok: false, error: r.full ? `A list holds at most ${LIST_ITEMS_MAX} titles.` : "Titles you added by hand can't go on a list." } as const;
    return ok({ added: r.added, itemCount: r.itemCount, isNsfw: r.isNsfw });
  });
}

export async function removeItemFor(db: Db, userId: string, listId: string, mediaItemId: string): Promise<ActionResult<{ itemCount: number }>> {
  if (!UUID.test(mediaItemId)) return { ok: false, error: "Title not found" };
  return db.transaction(async (tx) => {
    if (!(await ownList(tx, listId, userId))) return NOT_FOUND;
    await tx.select({ id: mediaLists.id }).from(mediaLists).where(eq(mediaLists.id, listId)).for("update");
    await tx.delete(mediaListItems).where(and(eq(mediaListItems.listId, listId), eq(mediaListItems.mediaItemId, mediaItemId)));
    const rest = await tx.select({ id: mediaListItems.id }).from(mediaListItems).where(eq(mediaListItems.listId, listId)).orderBy(asc(mediaListItems.position));
    await writePositions(tx, listId, rest.map((r) => r.id));
    const { itemCount } = await touchItems(tx, listId);
    return ok({ itemCount });
  });
}

export async function updateNoteFor(db: Db, userId: string, itemId: string, note: string): Promise<ActionResult> {
  const text = note.trim();
  if (text.length > LIST_NOTE_MAX) return { ok: false, error: `Notes are at most ${LIST_NOTE_MAX} characters` };
  if (!UUID.test(itemId)) return { ok: false, error: "Title not found" };
  const owned = db.select({ id: mediaLists.id }).from(mediaLists).where(eq(mediaLists.userId, userId));
  const rows = await db
    .update(mediaListItems)
    .set({ note: text || null })
    .where(and(eq(mediaListItems.id, itemId), inArray(mediaListItems.listId, owned)))
    .returning({ listId: mediaListItems.listId });
  if (!rows.length) return { ok: false, error: "Title not found" };
  await db.update(mediaLists).set({ updatedAt: new Date() }).where(eq(mediaLists.id, rows[0].listId));
  return done;
}

/** Start a section at this title, or with an empty heading, stop starting one there. */
export async function updateSectionFor(db: Db, userId: string, itemId: string, section: string): Promise<ActionResult> {
  const text = section.trim().replace(/\s+/g, " ");
  if (text.length > LIST_SECTION_MAX) return { ok: false, error: `Section headings are at most ${LIST_SECTION_MAX} characters` };
  if (!UUID.test(itemId)) return { ok: false, error: "Title not found" };
  const owned = db.select({ id: mediaLists.id }).from(mediaLists).where(eq(mediaLists.userId, userId));
  const rows = await db
    .update(mediaListItems)
    .set({ section: text || null })
    .where(and(eq(mediaListItems.id, itemId), inArray(mediaListItems.listId, owned)))
    .returning({ listId: mediaListItems.listId });
  if (!rows.length) return { ok: false, error: "Title not found" };
  await db.update(mediaLists).set({ updatedAt: new Date() }).where(eq(mediaLists.id, rows[0].listId));
  return done;
}

async function writePositions(tx: Tx, listId: string, itemIds: string[]) {
  if (!itemIds.length) return;
  const order = sql.join(itemIds.map((id, i) => sql`(${id}::uuid, ${i}::int)`), sql`, `);
  await tx.execute(sql`update media_list_items m set position = o.position from (values ${order}) as o(id, position) where m.id = o.id and m.list_id = ${listId}`);
}

/** `itemIds` must name every row of the list exactly once, so a stale editor can't drop titles. */
export async function reorderFor(db: Db, userId: string, listId: string, itemIds: string[]): Promise<ActionResult> {
  return db.transaction(async (tx) => {
    if (!(await ownList(tx, listId, userId))) return NOT_FOUND;
    await tx.select({ id: mediaLists.id }).from(mediaLists).where(eq(mediaLists.id, listId)).for("update");
    const current = await tx.select({ id: mediaListItems.id }).from(mediaListItems).where(eq(mediaListItems.listId, listId));
    const known = new Set(current.map((c) => c.id));
    if (itemIds.length !== known.size || new Set(itemIds).size !== itemIds.length || itemIds.some((id) => !known.has(id)))
      return { ok: false, error: "This list changed in another tab. Reload the page and try again." } as const;
    await writePositions(tx, listId, itemIds);
    await tx.update(mediaLists).set({ updatedAt: new Date() }).where(eq(mediaLists.id, listId));
    return done;
  });
}

export interface LibraryFilter {
  status?: EntryStatus;
  type?: MediaType;
  minRating?: number;
}

/** Add everything in the user's own library that matches, best rated first. */
export async function bulkAddFor(db: Db, userId: string, listId: string, filter: LibraryFilter): Promise<ActionResult<{ added: number; itemCount: number }>> {
  const rows = await db
    .select({ id: libraryEntries.mediaItemId })
    .from(libraryEntries)
    .innerJoin(mediaItems, eq(mediaItems.id, libraryEntries.mediaItemId))
    .where(
      and(
        eq(libraryEntries.userId, userId),
        ne(mediaItems.source, "manual"),
        filter.status ? eq(libraryEntries.status, filter.status) : undefined,
        filter.type ? eq(mediaItems.type, filter.type) : undefined,
        filter.minRating ? and(isNotNull(libraryEntries.rating), sql`${libraryEntries.rating} >= ${filter.minRating}`) : undefined,
      ),
    )
    .orderBy(sql`${libraryEntries.rating} desc nulls last`, asc(mediaItems.title))
    .limit(LIST_ITEMS_MAX);
  if (!rows.length) return { ok: false, error: "Nothing in your library matches that." };
  return db.transaction(async (tx) => {
    if (!(await ownList(tx, listId, userId))) return NOT_FOUND;
    const r = await appendItems(tx, listId, rows.map((x) => x.id));
    return ok({ added: r.added, itemCount: r.itemCount });
  });
}

// --- Other people's lists ------------------------------------------------------------------

async function toggle(db: Db, table: typeof mediaListLikes | typeof mediaListBookmarks, column: "likeCount" | "bookmarkCount", actor: ListActor, listId: string) {
  return db.transaction(async (tx) => {
    const list = await viewableList(tx, listId, actor);
    if (!list) return NOT_FOUND;
    await tx.select({ id: mediaLists.id }).from(mediaLists).where(eq(mediaLists.id, listId)).for("update");
    const mine = and(eq(table.listId, listId), eq(table.userId, actor.id));
    const removed = await tx.delete(table).where(mine).returning({ listId: table.listId });
    if (!removed.length) await tx.insert(table).values({ listId, userId: actor.id });
    const count = await tx.$count(table, eq(table.listId, listId));
    await tx.update(mediaLists).set({ [column]: count }).where(eq(mediaLists.id, listId));
    return ok({ on: !removed.length, count });
  });
}

export const toggleLikeFor = (db: Db, actor: ListActor, listId: string): Promise<ActionResult<{ on: boolean; count: number }>> => toggle(db, mediaListLikes, "likeCount", actor, listId);
export const toggleBookmarkFor = (db: Db, actor: ListActor, listId: string): Promise<ActionResult<{ on: boolean; count: number }>> => toggle(db, mediaListBookmarks, "bookmarkCount", actor, listId);

export async function addCommentFor(
  db: Db,
  actor: ListActor,
  listId: string,
  input: { body: string; hasSpoiler?: boolean; parentId?: string | null },
): Promise<ActionResult<{ id: string; parentId: string | null; createdAt: Date }>> {
  const body = input.body.trim();
  if (!body) return { ok: false, error: "Write a comment first" };
  if (body.length > LIST_COMMENT_MAX) return { ok: false, error: `Comments are at most ${LIST_COMMENT_MAX.toLocaleString("en-US")} characters` };
  if (!(await viewableList(db, listId, actor))) return NOT_FOUND;
  let parentId: string | null = null;
  if (input.parentId) {
    const [parent] = UUID.test(input.parentId)
      ? await db.select().from(mediaListComments).where(and(eq(mediaListComments.id, input.parentId), eq(mediaListComments.listId, listId)))
      : [];
    if (!parent) return { ok: false, error: "That comment is gone" };
    // One level deep: a reply to a reply joins the same thread.
    parentId = parent.parentId ?? parent.id;
  }
  const [c] = await db
    .insert(mediaListComments)
    .values({ listId, userId: actor.id, parentId, body, hasSpoiler: input.hasSpoiler === true })
    .returning({ id: mediaListComments.id, parentId: mediaListComments.parentId, createdAt: mediaListComments.createdAt });
  return ok(c);
}

/** The author, the list's owner or an admin. Replies go with their thread. */
export async function deleteCommentFor(db: Db, actor: ListActor, commentId: string): Promise<ActionResult> {
  if (!UUID.test(commentId)) return { ok: false, error: "Comment not found" };
  const [row] = await db
    .select({ author: mediaListComments.userId, owner: mediaLists.userId })
    .from(mediaListComments)
    .innerJoin(mediaLists, eq(mediaLists.id, mediaListComments.listId))
    .where(eq(mediaListComments.id, commentId));
  if (!row || (row.author !== actor.id && row.owner !== actor.id && !actor.isAdmin)) return { ok: false, error: "Comment not found" };
  await db.delete(mediaListComments).where(eq(mediaListComments.id, commentId));
  return done;
}

/** Put the list's next titles the viewer doesn't have in their library, PLAN_BATCH at a time. */
export async function planListFor(db: Db, actor: ListActor, listId: string): Promise<ActionResult<{ added: number; remaining: number }>> {
  if (!(await viewableList(db, listId, actor))) return NOT_FOUND;
  const mine = db.select({ id: libraryEntries.mediaItemId }).from(libraryEntries).where(eq(libraryEntries.userId, actor.id));
  const rows = await db
    .select({ id: mediaItems.id, type: mediaItems.type, totalUnit: mediaItems.totalUnit })
    .from(mediaListItems)
    .innerJoin(mediaItems, eq(mediaItems.id, mediaListItems.mediaItemId))
    .where(and(eq(mediaListItems.listId, listId), notInArray(mediaItems.id, mine), allowsAdult(actor.mode) ? undefined : sql`not coalesce(${adultItem}, false)`))
    .orderBy(asc(mediaListItems.position));
  const batch = rows.slice(0, PLAN_BATCH);
  for (const r of batch) await ensureEntry(db, actor.id, r.id, "planning", r.totalUnit ?? MEDIA_TYPE_META[r.type].defaultUnit);
  return ok({ added: batch.length, remaining: rows.length - batch.length });
}

/** A private copy to start from, notes and sections included. */
export async function cloneListFor(db: Db, actor: ListActor, listId: string): Promise<ActionResult<{ id: string; slug: string }>> {
  const source = await viewableList(db, listId, actor);
  if (!source) return NOT_FOUND;
  const created = await createListFor(db, actor.id, {
    title: source.title,
    description: source.description ?? "",
    visibility: "private",
    isRanked: source.isRanked,
    isNsfw: source.isNsfw,
    tags: source.tags,
  });
  if (!created.ok) return created;
  const items = await db
    .select({ id: mediaListItems.mediaItemId, note: mediaListItems.note, section: mediaListItems.section })
    .from(mediaListItems)
    .where(eq(mediaListItems.listId, listId))
    .orderBy(asc(mediaListItems.position));
  await db.transaction((tx) => appendItems(tx, created.data.id, items.map((i) => i.id), new Map(items.map((i) => [i.id, i.note])), new Map(items.map((i) => [i.id, i.section]))));
  return created;
}

/** Propose a list's titles as picks in a club the actor belongs to, skipping ones already proposed. */
export async function proposeListFor(db: Db, actor: ListActor, clubId: string, listId: string, max = 10): Promise<ActionResult<{ added: number }>> {
  if (!UUID.test(clubId)) return { ok: false, error: "Club not found" };
  const [member] = await db.select({ id: clubMembers.userId }).from(clubMembers).where(and(eq(clubMembers.clubId, clubId), eq(clubMembers.userId, actor.id)));
  if (!member) return { ok: false, error: "Join the club first" };
  const list = await viewableList(db, listId, actor);
  if (!list) return NOT_FOUND;
  if (list.isNsfw) return { ok: false, error: "18+ lists can't be proposed to a club." };
  const picked = db.select({ id: clubPicks.mediaItemId }).from(clubPicks).where(eq(clubPicks.clubId, clubId));
  const rows = await db
    .select({ id: mediaListItems.mediaItemId })
    .from(mediaListItems)
    .where(and(eq(mediaListItems.listId, listId), notInArray(mediaListItems.mediaItemId, picked)))
    .orderBy(asc(mediaListItems.position))
    .limit(max);
  if (rows.length) await db.insert(clubPicks).values(rows.map((r) => ({ clubId, mediaItemId: r.id, proposedBy: actor.id })));
  return ok({ added: rows.length });
}
