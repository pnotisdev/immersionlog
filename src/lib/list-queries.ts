/**
 * Reads for community lists. Every query that can return someone else's list goes through
 * listedWhere(): public, not moderated, owner's profile public, and nothing 18+ unless the
 * viewer turned that on. The flag on the list is checked together with the titles on it, so
 * a title that became 18+ after it was added can't slip through.
 */
import "server-only";
import { and, asc, desc, eq, exists, gte, ilike, inArray, or, sql, type SQL } from "drizzle-orm";
import { db as defaultDb, type Db } from "@/db";
import {
  type EntryStatus,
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
import type { ListSort } from "@/lib/lists";
import { canView, type List } from "@/lib/list-service";
import { MEDIA_TYPE_META } from "@/lib/media";
import { allowsAdult, type NsfwMode } from "@/lib/nsfw";
import type { JitenStats } from "@/lib/sources/types";
import { getVnRecords } from "@/lib/vndb-catalog";

export interface ListViewer {
  id: string | null;
  mode: NsfwMode;
  isAdmin?: boolean;
}
export const ANONYMOUS: ListViewer = { id: null, mode: "safe" };

const isAdultItem = sql`${mediaItems.metadata}->>'adult' = 'true'`;
/** Jiten difficulty of a media item, when linked. */
const jitenDifficulty = sql`case when jsonb_typeof(${mediaItems.metadata}->'jiten'->'difficulty') = 'number' then (${mediaItems.metadata}->'jiten'->>'difficulty')::real end`;

const holdsAdult = (db: Db) =>
  exists(
    db
      .select({ one: sql`1` })
      .from(mediaListItems)
      .innerJoin(mediaItems, eq(mediaItems.id, mediaListItems.mediaItemId))
      .where(and(eq(mediaListItems.listId, mediaLists.id), isAdultItem)),
  );

/** What may be listed anywhere for this viewer. Needs mediaLists joined with its owner (user). */
function listedWhere(db: Db, viewer: ListViewer): SQL {
  return and(
    eq(mediaLists.visibility, "public"),
    eq(mediaLists.hidden, false),
    eq(user.publicProfile, true),
    eq(user.banned, false),
    allowsAdult(viewer.mode) && viewer.id ? undefined : sql`not ${mediaLists.isNsfw} and not ${holdsAdult(db)}`,
  )!;
}

export interface ListCard {
  id: string;
  slug: string;
  title: string;
  description: string | null;
  visibility: List["visibility"];
  isNsfw: boolean;
  hidden: boolean;
  tags: string[];
  itemCount: number;
  likeCount: number;
  bookmarkCount: number;
  commentCount: number;
  updatedAt: Date;
  owner: { id: string; name: string; username: string | null; image: string | null };
  /** Up to four covers, in list order. */
  covers: { url: string | null; title: string }[];
  difficulty: { min: number; max: number } | null;
}

const ORDER: Record<ListSort, SQL[]> = {
  popular: [desc(sql`${mediaLists.likeCount} * 2 + ${mediaLists.bookmarkCount}`), desc(mediaLists.updatedAt)],
  updated: [desc(mediaLists.updatedAt)],
  saved: [desc(mediaLists.bookmarkCount), desc(mediaLists.updatedAt)],
  items: [desc(mediaLists.itemCount), desc(mediaLists.updatedAt)],
  newest: [desc(mediaLists.createdAt)],
};

async function cards(db: Db, where: SQL | undefined, order: SQL[], limit: number, offset = 0): Promise<ListCard[]> {
  const rows = await db
    .select({
      list: mediaLists,
      owner: { id: user.id, name: user.name, username: user.username, image: user.image },
      commentCount: sql<number>`(select count(*) from ${mediaListComments} where ${mediaListComments.listId} = ${mediaLists.id})`.mapWith(Number),
    })
    .from(mediaLists)
    .innerJoin(user, eq(user.id, mediaLists.userId))
    .where(where)
    .orderBy(...order, asc(mediaLists.id))
    .limit(limit)
    .offset(offset);
  if (!rows.length) return [];
  const items = await db
    .select({ listId: mediaListItems.listId, url: mediaItems.coverUrl, title: mediaItems.title, difficulty: sql<number | null>`${jitenDifficulty}` })
    .from(mediaListItems)
    .innerJoin(mediaItems, eq(mediaItems.id, mediaListItems.mediaItemId))
    .where(inArray(mediaListItems.listId, rows.map((r) => r.list.id)))
    .orderBy(asc(mediaListItems.position));
  const byList = new Map<string, typeof items>();
  for (const i of items) byList.set(i.listId, [...(byList.get(i.listId) ?? []), i]);
  return rows.map(({ list, owner, commentCount }) => {
    const mine = byList.get(list.id) ?? [];
    const scored = mine.map((i) => i.difficulty).filter((d): d is number => d != null).map(Number);
    return {
      id: list.id,
      slug: list.slug,
      title: list.title,
      description: list.description,
      visibility: list.visibility,
      isNsfw: list.isNsfw,
      hidden: list.hidden,
      tags: list.tags,
      itemCount: list.itemCount,
      likeCount: list.likeCount,
      bookmarkCount: list.bookmarkCount,
      updatedAt: list.updatedAt,
      commentCount,
      owner,
      covers: mine.filter((i) => i.url).slice(0, 4).map((i) => ({ url: i.url, title: i.title })),
      difficulty: scored.length ? { min: Math.min(...scored), max: Math.max(...scored) } : null,
    };
  });
}

export type MediumFilter = MediaType | "mixed";

export interface ExploreOptions {
  q?: string;
  medium?: MediumFilter;
  tag?: string;
  /** Jiten band the list's average title falls in. */
  band?: "beginner" | "intermediate" | "advanced";
  nsfw?: "all" | "nsfw_only";
  sort?: ListSort;
  limit?: number;
  offset?: number;
  minItems?: number;
}

const ofList = (db: Db) =>
  db
    .select({
      listId: mediaListItems.listId,
      types: sql<number>`count(distinct ${mediaItems.type})`.mapWith(Number).as("types"),
      firstType: sql<string>`min(${mediaItems.type}::text)`.as("first_type"),
      avgDifficulty: sql<number | null>`avg(${jitenDifficulty})`.as("avg_difficulty"),
    })
    .from(mediaListItems)
    .innerJoin(mediaItems, eq(mediaItems.id, mediaListItems.mediaItemId))
    .groupBy(mediaListItems.listId);

export async function exploreLists(viewer: ListViewer, opts: ExploreOptions = {}, db: Db = defaultDb): Promise<{ lists: ListCard[]; total: number }> {
  const facts = ofList(db).as("facts");
  const inFacts = (cond: SQL) => inArray(mediaLists.id, db.select({ id: facts.listId }).from(facts).where(cond));
  const q = opts.q?.trim().replace(/[\\%_]/g, "\\$&");
  const where = and(
    listedWhere(db, viewer),
    gte(mediaLists.itemCount, opts.minItems ?? 1),
    q ? or(ilike(mediaLists.title, `%${q}%`), ilike(mediaLists.description, `%${q}%`), sql`${q.toLowerCase()} = any(${mediaLists.tags})`) : undefined,
    opts.tag ? sql`${opts.tag} = any(${mediaLists.tags})` : undefined,
    opts.medium === "mixed" ? inFacts(sql`${facts.types} > 1`) : opts.medium ? inFacts(sql`${facts.types} = 1 and ${facts.firstType} = ${opts.medium}`) : undefined,
    opts.band === "beginner" ? inFacts(sql`${facts.avgDifficulty} <= 1.8`) : undefined,
    opts.band === "intermediate" ? inFacts(sql`${facts.avgDifficulty} > 1.8 and ${facts.avgDifficulty} < 3`) : undefined,
    opts.band === "advanced" ? inFacts(sql`${facts.avgDifficulty} >= 3`) : undefined,
    opts.nsfw === "nsfw_only" ? eq(mediaLists.isNsfw, true) : undefined,
  );
  const [{ n }] = await db.select({ n: sql<number>`count(*)`.mapWith(Number) }).from(mediaLists).innerJoin(user, eq(user.id, mediaLists.userId)).where(where);
  return { lists: n ? await cards(db, where, ORDER[opts.sort ?? "popular"], opts.limit ?? 24, opts.offset ?? 0) : [], total: n };
}

/** Tags in use on lists this viewer can find, most used first. */
export async function popularListTags(viewer: ListViewer, limit = 14, db: Db = defaultDb): Promise<string[]> {
  const tags = db
    .select({ tag: sql<string>`unnest(${mediaLists.tags})`.as("tag") })
    .from(mediaLists)
    .innerJoin(user, eq(user.id, mediaLists.userId))
    .where(and(listedWhere(db, viewer), gte(mediaLists.itemCount, 1)))
    .as("t");
  const rows = await db.select({ tag: tags.tag }).from(tags).groupBy(tags.tag).orderBy(desc(sql`count(*)`), asc(tags.tag)).limit(limit);
  return rows.map((r) => r.tag);
}

export const myLists = (userId: string, db: Db = defaultDb) => cards(db, eq(mediaLists.userId, userId), ORDER.updated, 200);

/** Saved lists the viewer can still open; their own private ones included. */
export async function savedLists(viewer: ListViewer & { id: string }, db: Db = defaultDb): Promise<ListCard[]> {
  const saved = db.select({ id: mediaListBookmarks.listId }).from(mediaListBookmarks).where(eq(mediaListBookmarks.userId, viewer.id));
  const open = and(
    inArray(mediaLists.visibility, ["public", "unlisted"]),
    eq(mediaLists.hidden, false),
    eq(user.publicProfile, true),
    eq(user.banned, false),
    allowsAdult(viewer.mode) ? undefined : sql`not ${mediaLists.isNsfw} and not ${holdsAdult(db)}`,
  );
  return cards(db, and(inArray(mediaLists.id, saved), or(eq(mediaLists.userId, viewer.id), open)), ORDER.updated, 200);
}

/** The public lists on someone's profile. */
export const profileLists = (ownerId: string, viewer: ListViewer, db: Db = defaultDb) => cards(db, and(listedWhere(db, viewer), eq(mediaLists.userId, ownerId)), ORDER.updated, 100);

/** Lists a title is on, for its page. */
export async function listsWithTitle(mediaItemId: string, viewer: ListViewer, limit = 6, db: Db = defaultDb): Promise<{ lists: ListCard[]; total: number }> {
  const on = db.select({ id: mediaListItems.listId }).from(mediaListItems).where(eq(mediaListItems.mediaItemId, mediaItemId));
  const where = and(listedWhere(db, viewer), inArray(mediaLists.id, on));
  const [{ n }] = await db.select({ n: sql<number>`count(*)`.mapWith(Number) }).from(mediaLists).innerJoin(user, eq(user.id, mediaLists.userId)).where(where);
  return { lists: n ? await cards(db, where, ORDER.popular, limit) : [], total: n };
}

/** Public, all-ages lists with enough on them to be worth a search result. */
export async function sitemapLists(limit = 5000, db: Db = defaultDb): Promise<{ slug: string; updatedAt: Date }[]> {
  return db
    .select({ slug: mediaLists.slug, updatedAt: mediaLists.updatedAt })
    .from(mediaLists)
    .innerJoin(user, eq(user.id, mediaLists.userId))
    .where(and(listedWhere(db, ANONYMOUS), gte(mediaLists.itemCount, 3)))
    .orderBy(desc(mediaLists.updatedAt))
    .limit(limit);
}

// --- One list --------------------------------------------------------------------------------

export interface ListItemView {
  id: string;
  mediaItemId: string;
  slug: string | null;
  source: string;
  position: number;
  note: string | null;
  /** A heading this title starts a section with. */
  section: string | null;
  title: string;
  titleNative: string | null;
  coverUrl: string | null;
  type: MediaType;
  year: number | null;
  totalAmount: number | null;
  totalUnit: string | null;
  metadata: Record<string, unknown> | null;
  adult: boolean;
  difficulty: number | null;
  characterCount: number | null;
  voicedLevel: number | null;
  vnLengthBucket: number | null;
  /** The source site's score, 0–100. */
  rating: number | null;
  /** The viewer's own library status. */
  status: EntryStatus | null;
  /** The viewer's progress on it, in progressUnit, when it's in their library. */
  progress: number | null;
  progressUnit: string | null;
}

export interface ListDetail {
  list: List;
  owner: { id: string; name: string; username: string | null; image: string | null };
  /** In list order. Empty when the viewer has to turn 18+ titles on first (`gated`). */
  items: ListItemView[];
  gated: boolean;
  /** Public, all-ages and not moderated: fine for search engines. */
  indexable: boolean;
  isOwner: boolean;
  liked: boolean;
  bookmarked: boolean;
}

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

function sourceRating(md: Record<string, unknown> | null): number | null {
  const d = md?.details as Record<string, unknown> | undefined;
  const anilist = typeof d?.["AniList score"] === "string" ? /^(\d+)/.exec(d["AniList score"])?.[1] : null;
  if (anilist) return Number(anilist);
  const vndb = typeof d?.["VNDB rating"] === "string" ? /^([\d.]+)/.exec(d["VNDB rating"])?.[1] : null;
  return vndb ? Number(vndb) * 10 : null;
}

/** Null when there's no such list for this viewer, private and moderated ones included. */
export async function getList(slug: string, viewer: ListViewer, db: Db = defaultDb): Promise<ListDetail | null> {
  const [row] = await db
    .select({ list: mediaLists, owner: { id: user.id, name: user.name, username: user.username, image: user.image }, publicProfile: user.publicProfile, banned: user.banned })
    .from(mediaLists)
    .innerJoin(user, eq(user.id, mediaLists.userId))
    .where(eq(mediaLists.slug, slug));
  if (!row || !canView(row.list, row, viewer.id ? { id: viewer.id, isAdmin: viewer.isAdmin } : null)) return null;
  const isOwner = viewer.id === row.list.userId;

  const rows = await db
    .select({
      item: mediaListItems,
      media: mediaItems,
      status: viewer.id ? libraryEntries.status : sql<EntryStatus | null>`null`,
      progress: viewer.id ? libraryEntries.progress : sql<number | null>`null`,
      progressUnit: viewer.id ? libraryEntries.progressUnit : sql<string | null>`null`,
    })
    .from(mediaListItems)
    .innerJoin(mediaItems, eq(mediaItems.id, mediaListItems.mediaItemId))
    .leftJoin(libraryEntries, and(eq(libraryEntries.mediaItemId, mediaItems.id), eq(libraryEntries.userId, viewer.id ?? "")))
    .where(eq(mediaListItems.listId, row.list.id))
    .orderBy(asc(mediaListItems.position));
  const adult = row.list.isNsfw || rows.some((r) => r.media.metadata?.adult === true);
  const gated = adult && !isOwner && !(viewer.id && allowsAdult(viewer.mode));
  const base = {
    list: { ...row.list, isNsfw: adult },
    owner: row.owner,
    gated,
    indexable: row.list.visibility === "public" && !row.list.hidden && !adult && row.publicProfile && !row.banned,
    isOwner,
  };
  if (gated) return { ...base, items: [], liked: false, bookmarked: false };

  const vns = await getVnRecords(rows.filter((r) => r.media.source === "vndb" && r.media.sourceId).map((r) => r.media.sourceId!), db);
  const items = rows.map(({ item, media, status, progress, progressUnit }): ListItemView => {
    const jiten = (media.metadata?.jiten ?? null) as JitenStats | null;
    const vn = media.source === "vndb" && media.sourceId ? vns.get(media.sourceId) : undefined;
    return {
      id: item.id,
      mediaItemId: media.id,
      slug: media.slug,
      source: media.source,
      position: item.position,
      note: item.note,
      section: item.section ?? null,
      title: media.title,
      titleNative: media.titleNative,
      coverUrl: media.coverUrl,
      type: media.type,
      year: media.year,
      totalAmount: media.totalAmount,
      totalUnit: media.totalUnit,
      metadata: media.metadata,
      adult: media.metadata?.adult === true,
      difficulty: num(jiten?.difficulty),
      characterCount: num(jiten?.characterCount),
      voicedLevel: vn?.voicedLevel ?? num(media.metadata?.voicedLevel),
      vnLengthBucket: vn?.lengthBucket ?? num(media.metadata?.lengthBucket),
      rating: vn?.rating ?? sourceRating(media.metadata),
      status: status ?? null,
      progress: status ? (progress ?? null) : null,
      progressUnit: status ? (progressUnit ?? null) : null,
    };
  });
  const [liked, bookmarked] = viewer.id
    ? await Promise.all([
        db.$count(mediaListLikes, and(eq(mediaListLikes.listId, row.list.id), eq(mediaListLikes.userId, viewer.id))),
        db.$count(mediaListBookmarks, and(eq(mediaListBookmarks.listId, row.list.id), eq(mediaListBookmarks.userId, viewer.id))),
      ])
    : [0, 0];
  return { ...base, items, liked: liked > 0, bookmarked: bookmarked > 0 };
}

export interface ListInsights {
  mix: { type: MediaType; count: number }[];
  difficulty: { median: number; min: number; max: number; scored: number } | null;
  characters: number;
  /** How many titles the character total covers. */
  counted: number;
  /** Characters across reading media only (excludes anime/movie/video subtitle counts). */
  readingCharacters: number;
  readingCounted: number;
  progress: Record<"finished" | "active" | "planning" | "none", number>;
}

export function listInsights(items: ListItemView[]): ListInsights {
  const mix = new Map<MediaType, number>();
  for (const i of items) mix.set(i.type, (mix.get(i.type) ?? 0) + 1);
  const scored = items.map((i) => i.difficulty).filter((d): d is number => d != null).sort((a, b) => a - b);
  const mid = Math.floor(scored.length / 2);
  const counted = items.filter((i) => i.characterCount != null);
  const readingCounted = counted.filter((i) => MEDIA_TYPE_META[i.type].group === "reading");
  const progress = { finished: 0, active: 0, planning: 0, none: 0 };
  for (const i of items) {
    if (i.status === "finished") progress.finished++;
    else if (i.status === "active" || i.status === "paused") progress.active++;
    else if (i.status === "planning") progress.planning++;
    else progress.none++;
  }
  return {
    mix: [...mix].map(([type, count]) => ({ type, count })).sort((a, b) => b.count - a.count),
    difficulty: scored.length
      ? { median: scored.length % 2 ? scored[mid] : (scored[mid - 1] + scored[mid]) / 2, min: scored[0], max: scored[scored.length - 1], scored: scored.length }
      : null,
    characters: counted.reduce((a, i) => a + i.characterCount!, 0),
    counted: counted.length,
    readingCharacters: readingCounted.reduce((a, i) => a + i.characterCount!, 0),
    readingCounted: readingCounted.length,
    progress,
  };
}

export interface ListCommentView {
  id: string;
  parentId: string | null;
  body: string;
  hasSpoiler: boolean;
  createdAt: string;
  author: { id: string; name: string; username: string | null; image: string | null };
}

export async function listComments(listId: string, db: Db = defaultDb): Promise<ListCommentView[]> {
  const rows = await db
    .select({ c: mediaListComments, author: { id: user.id, name: user.name, username: user.username, image: user.image } })
    .from(mediaListComments)
    .innerJoin(user, eq(user.id, mediaListComments.userId))
    .where(and(eq(mediaListComments.listId, listId), eq(user.banned, false)))
    .orderBy(asc(mediaListComments.createdAt))
    .limit(500);
  return rows.map(({ c, author }) => ({ id: c.id, parentId: c.parentId, body: c.body, hasSpoiler: c.hasSpoiler, createdAt: c.createdAt.toISOString(), author }));
}

/** The user's lists for an "add to list" menu, with whether the title is already on each. */
export async function myListsFor(userId: string, mediaItemId: string | null, db: Db = defaultDb): Promise<{ id: string; slug: string; title: string; itemCount: number; has: boolean }[]> {
  const has = mediaItemId
    ? // Spelled out: in a single-table select drizzle drops the table name, and "id" would mean the inner one.
      sql<boolean>`exists (select 1 from media_list_items i where i.list_id = media_lists.id and i.media_item_id = ${mediaItemId})`
    : sql<boolean>`false`;
  return db
    .select({ id: mediaLists.id, slug: mediaLists.slug, title: mediaLists.title, itemCount: mediaLists.itemCount, has })
    .from(mediaLists)
    .where(eq(mediaLists.userId, userId))
    .orderBy(desc(mediaLists.updatedAt))
    .limit(100);
}
