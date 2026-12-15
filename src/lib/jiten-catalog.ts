/**
 * Reads and writes for the local Jiten.moe mirror (src/db/schema/jiten.ts). Every
 * function takes the database explicitly so the sync job, the app and the tests (an
 * in-memory PGlite) share one implementation. Nothing here touches the network.
 */
import "server-only";
import { and, asc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import type { Db } from "@/db";
import { jitenDeckLinks, jitenDecks, type MediaType } from "@/db/schema";
import {
  deckSearchText,
  hasDate,
  type JitenDeck,
  jitenCoverUrl,
  jitenDeckUrl,
  jitenStats,
  jitenTypeFits,
  parseJitenLink,
  compactTitle,
} from "@/lib/sources/jiten-deck";
import type { JitenStats } from "@/lib/sources/types";

export type JitenDeckRow = typeof jitenDecks.$inferSelect;
type NewDeckRow = typeof jitenDecks.$inferInsert;
type LinkRow = typeof jitenDeckLinks.$inferSelect;

/** The full deck DTO both endpoints return (a superset of JitenDeck). */
export interface JitenApiDeck extends JitenDeck {
  creationDate?: string | null;
  difficulty?: number | null;
  difficultyOverride?: number | null;
  difficultyAlgorithmic?: number | null;
  uniqueWordUsedOnceCount?: number | null;
  uniqueKanjiUsedOnceCount?: number | null;
  speechDuration?: number | null;
  speechMoraCount?: number | null;
  runtimeSeconds?: number | null;
  medianChildRuntimeSeconds?: number | null;
  averageSentenceLength?: number | null;
  hideAverageSentenceLength?: boolean | null;
  externalRating?: number | null;
  popularityRank?: number | null;
  popularityGlobalRank?: number | null;
  genres?: number[] | null;
  tags?: { tagId: number; name: string; percentage: number }[] | null;
  relationships?: { targetDeckId: number; relationshipType: number; isInverse: boolean }[] | null;
}

/** More hits than this means the query was too vague to be useful (Kechimochi's rule). */
export const TOO_VAGUE = 25;
export const SUBDECK_PAGE = 25;

// --- API payload → row ----------------------------------------------------------------

const INT_MAX = 2_147_483_647;
const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
/** Non-negative integer that fits an int column, else null. */
const int = (v: unknown) => (finite(v) && v >= 0 ? Math.min(Math.round(v), INT_MAX) : null);
const bigintOrNull = (v: unknown) => (finite(v) && v >= 0 ? Math.round(v) : null);
const num = (v: unknown) => (finite(v) ? v : null);
/** Jiten's -1 "not computed / no override" → null. */
const score = (v: unknown) => (finite(v) && v >= 0 ? v : null);
const str = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);

function releaseDate(v: string | null | undefined): string | null {
  if (!hasDate(v)) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v);
  return m && m[2] !== "00" && m[3] !== "00" ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

function timestamp(v: string | null | undefined): Date | null {
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) || d.getUTCFullYear() < 1900 ? null : d;
}

function cleanAliases(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  const out = new Set<string>();
  for (const a of v) {
    const s = str(a, 300);
    if (s) out.add(s);
    if (out.size >= 50) break;
  }
  return [...out];
}

export function deckToRow(d: JitenApiDeck, opts: { childOrder?: number | null; now: Date }): NewDeckRow {
  const parentDeckId = int(d.parentDeckId) || null;
  const aliases = cleanAliases(d.aliases);
  const originalTitle = str(d.originalTitle, 1000) ?? `Deck ${d.deckId}`;
  const romajiTitle = str(d.romajiTitle, 1000);
  const englishTitle = str(d.englishTitle, 1000);
  const children = int(d.childrenDeckCount) ?? 0;
  return {
    deckId: d.deckId,
    parentDeckId,
    childOrder: opts.childOrder ?? null,
    mediaType: int(d.mediaType) ?? 0,
    originalTitle,
    romajiTitle,
    englishTitle,
    aliases,
    description: str(d.description, 4000),
    coverUrl: jitenCoverUrl(d.coverName),
    releaseDate: releaseDate(d.releaseDate),
    creationDate: timestamp(d.creationDate),
    childrenDeckCount: children,
    difficulty: finite(d.difficulty) && d.difficulty >= 0 && d.difficulty <= 32767 ? Math.round(d.difficulty) : null,
    difficultyRaw: score(d.difficultyRaw),
    difficultyOverride: score(d.difficultyOverride),
    difficultyAlgorithmic: score(d.difficultyAlgorithmic),
    characterCount: int(d.characterCount),
    wordCount: int(d.wordCount),
    uniqueWordCount: int(d.uniqueWordCount),
    uniqueWordUsedOnceCount: int(d.uniqueWordUsedOnceCount),
    uniqueKanjiCount: int(d.uniqueKanjiCount),
    uniqueKanjiUsedOnceCount: int(d.uniqueKanjiUsedOnceCount),
    sentenceCount: int(d.sentenceCount),
    speechDuration: bigintOrNull(d.speechDuration),
    speechMoraCount: int(d.speechMoraCount),
    speechSpeed: num(d.speechSpeed),
    runtimeSeconds: int(d.runtimeSeconds),
    medianChildRuntimeSeconds: int(d.medianChildRuntimeSeconds),
    averageSentenceLength: d.hideAverageSentenceLength ? null : num(d.averageSentenceLength),
    dialoguePercentage: d.hideDialoguePercentage ? null : num(d.dialoguePercentage),
    externalRating: num(d.externalRating),
    popularityRank: int(d.popularityRank),
    popularityGlobalRank: int(d.popularityGlobalRank),
    genres: Array.isArray(d.genres) ? d.genres.filter(finite) : null,
    tags: Array.isArray(d.tags)
      ? d.tags.filter((t) => t && finite(t.tagId) && typeof t.name === "string").map((t) => ({ tagId: t.tagId, name: t.name.slice(0, 100), percentage: num(t.percentage) ?? 0 }))
      : null,
    relationships: Array.isArray(d.relationships)
      ? d.relationships.filter((r) => r && finite(r.targetDeckId)).map((r) => ({ targetDeckId: r.targetDeckId, relationshipType: num(r.relationshipType) ?? 0, isInverse: !!r.isInverse }))
      : null,
    searchText: parentDeckId ? null : deckSearchText([originalTitle, romajiTitle, englishTitle, ...aliases]),
    // A deck without sub-decks is complete as soon as one full payload is in; one with
    // sub-decks only once the sync has paged through all of them (markDetailSynced).
    hasDetail: children === 0,
    syncedAt: opts.now,
  };
}

function linksFor(d: JitenApiDeck): Omit<LinkRow, "deckId">[] {
  const seen = new Map<string, Omit<LinkRow, "deckId">>();
  for (const l of d.links ?? []) {
    if (!l || typeof l.url !== "string") continue;
    const p = parseJitenLink(l.url);
    if (!p || p.url.length > 2000 || seen.has(p.url)) continue;
    seen.set(p.url, { linkType: int(l.linkType) ?? 0, source: p.source, sourceId: p.sourceId, url: p.url });
  }
  return [...seen.values()];
}

// --- Writes ---------------------------------------------------------------------------

export interface UpsertOptions {
  /**
   * "list" payloads carry aliases; "detail" payloads always send aliases: [], so a
   * detail upsert keeps the aliases (and search text) the list sync stored.
   */
  origin: "list" | "detail";
  /** For a page of sub-decks: the listing offset of decks[0], so children keep Jiten's order. */
  childOrderStart?: number;
  now?: Date;
}

const ex = (column: string) => sql.raw(`excluded."${column}"`);

/**
 * Idempotent upsert of decks plus their links (links are diffed, so re-syncing an
 * unchanged page writes no link rows). A changed sub-deck count flips has_detail back
 * to false so the next sync re-pages that deck's children.
 */
export async function upsertJitenDecks(db: Db, decks: JitenApiDeck[], opts: UpsertOptions): Promise<{ decks: number; linksAdded: number; linksRemoved: number }> {
  const now = opts.now ?? new Date();
  const unique = new Map<number, JitenApiDeck>();
  decks.forEach((d) => {
    if (d && Number.isInteger(d.deckId) && d.deckId > 0) unique.set(d.deckId, d);
  });
  if (!unique.size) return { decks: 0, linksAdded: 0, linksRemoved: 0 };
  const list = [...unique.values()];
  const rows = list.map((d) => deckToRow(d, { childOrder: opts.childOrderStart != null ? opts.childOrderStart + decks.indexOf(d) : null, now }));

  const keepAliases = opts.origin === "detail";
  let linksAdded = 0;
  let linksRemoved = 0;

  await db.transaction(async (tx) => {
    await tx
      .insert(jitenDecks)
      .values(rows)
      .onConflictDoUpdate({
        target: jitenDecks.deckId,
        set: {
          parentDeckId: ex("parent_deck_id"),
          childOrder: sql`coalesce(${ex("child_order")}, ${jitenDecks.childOrder})`,
          mediaType: ex("media_type"),
          originalTitle: ex("original_title"),
          romajiTitle: ex("romaji_title"),
          englishTitle: ex("english_title"),
          ...(keepAliases
            ? // Keep the list's aliases/search text, but a deck that turned out to be a sub-deck is never searched.
              { searchText: sql`case when ${ex("parent_deck_id")} is null then ${jitenDecks.searchText} end` }
            : { aliases: ex("aliases"), searchText: ex("search_text") }),
          description: ex("description"),
          coverUrl: ex("cover_url"),
          releaseDate: ex("release_date"),
          creationDate: ex("creation_date"),
          childrenDeckCount: ex("children_deck_count"),
          difficulty: ex("difficulty"),
          difficultyRaw: ex("difficulty_raw"),
          difficultyOverride: ex("difficulty_override"),
          difficultyAlgorithmic: ex("difficulty_algorithmic"),
          characterCount: ex("character_count"),
          wordCount: ex("word_count"),
          uniqueWordCount: ex("unique_word_count"),
          uniqueWordUsedOnceCount: ex("unique_word_used_once_count"),
          uniqueKanjiCount: ex("unique_kanji_count"),
          uniqueKanjiUsedOnceCount: ex("unique_kanji_used_once_count"),
          sentenceCount: ex("sentence_count"),
          speechDuration: ex("speech_duration"),
          speechMoraCount: ex("speech_mora_count"),
          speechSpeed: ex("speech_speed"),
          runtimeSeconds: ex("runtime_seconds"),
          medianChildRuntimeSeconds: ex("median_child_runtime_seconds"),
          averageSentenceLength: ex("average_sentence_length"),
          dialoguePercentage: ex("dialogue_percentage"),
          externalRating: ex("external_rating"),
          popularityRank: ex("popularity_rank"),
          popularityGlobalRank: ex("popularity_global_rank"),
          genres: ex("genres"),
          tags: ex("tags"),
          relationships: ex("relationships"),
          hasDetail: sql`case when ${jitenDecks.childrenDeckCount} is distinct from ${ex("children_deck_count")} then ${ex("has_detail")} else (${jitenDecks.hasDetail} or ${ex("has_detail")}) end`,
          syncedAt: ex("synced_at"),
        },
      });

    // Links: only for decks whose payload had a links array; diffed against what's stored.
    const withLinks = list.filter((d) => Array.isArray(d.links));
    if (!withLinks.length) return;
    const ids = withLinks.map((d) => d.deckId);
    const existing = await tx.select().from(jitenDeckLinks).where(inArray(jitenDeckLinks.deckId, ids));
    const key = (l: Pick<LinkRow, "deckId" | "url">) => `${l.deckId}\u0000${l.url}`;
    const stored = new Map(existing.map((l) => [key(l), l]));
    const wanted = new Map<string, LinkRow>();
    for (const d of withLinks) for (const l of linksFor(d)) wanted.set(key({ deckId: d.deckId, url: l.url }), { deckId: d.deckId, ...l });

    const stale = existing.filter((l) => !wanted.has(key(l)));
    const fresh = [...wanted.values()].filter((l) => {
      const s = stored.get(key(l));
      return !s || s.linkType !== l.linkType || s.source !== l.source || s.sourceId !== l.sourceId;
    });
    for (const l of stale) {
      await tx.delete(jitenDeckLinks).where(and(eq(jitenDeckLinks.deckId, l.deckId), eq(jitenDeckLinks.url, l.url)));
    }
    if (fresh.length) {
      await tx
        .insert(jitenDeckLinks)
        .values(fresh)
        .onConflictDoUpdate({
          target: [jitenDeckLinks.deckId, jitenDeckLinks.url],
          set: { linkType: ex("link_type"), source: ex("source"), sourceId: ex("source_id") },
        });
    }
    linksAdded = fresh.length;
    linksRemoved = stale.length;
  });
  return { decks: rows.length, linksAdded, linksRemoved };
}

/** A deck's children are all mirrored (called after the sync paged through every one). */
export async function markDetailSynced(db: Db, deckId: number, now = new Date()): Promise<void> {
  await db.update(jitenDecks).set({ hasDetail: true, detailSyncedAt: now }).where(eq(jitenDecks.deckId, deckId));
}

/** Jiten no longer has this deck (detail 404): drop it and its sub-decks. */
export async function deleteJitenDeck(db: Db, deckId: number): Promise<void> {
  await db.delete(jitenDecks).where(or(eq(jitenDecks.deckId, deckId), eq(jitenDecks.parentDeckId, deckId)));
}

// --- Reads ----------------------------------------------------------------------------

export function rowToDeck(row: JitenDeckRow, links: Pick<LinkRow, "linkType" | "url">[] = []): JitenDeck {
  return {
    deckId: row.deckId,
    parentDeckId: row.parentDeckId,
    originalTitle: row.originalTitle,
    romajiTitle: row.romajiTitle,
    englishTitle: row.englishTitle,
    mediaType: row.mediaType,
    coverName: row.coverUrl,
    childrenDeckCount: row.childrenDeckCount,
    description: row.description,
    releaseDate: row.releaseDate,
    characterCount: row.characterCount,
    wordCount: row.wordCount,
    uniqueKanjiCount: row.uniqueKanjiCount,
    difficultyRaw: row.difficultyRaw,
    uniqueWordCount: row.uniqueWordCount,
    sentenceCount: row.sentenceCount,
    dialoguePercentage: row.dialoguePercentage,
    speechSpeed: row.speechSpeed,
    runtimeSeconds: row.runtimeSeconds,
    aliases: row.aliases,
    genres: row.genres,
    links: links.map((l) => ({ linkType: l.linkType, url: l.url })),
  };
}

async function linksByDeck(db: Db, ids: number[]): Promise<Map<number, LinkRow[]>> {
  const out = new Map<number, LinkRow[]>();
  if (!ids.length) return out;
  const rows = await db.select().from(jitenDeckLinks).where(inArray(jitenDeckLinks.deckId, ids)).orderBy(asc(jitenDeckLinks.linkType), asc(jitenDeckLinks.url));
  for (const l of rows) out.set(l.deckId, [...(out.get(l.deckId) ?? []), l]);
  return out;
}

/** Decks by id, with links. Missing ids are simply absent. */
export async function getCatalogDecks(db: Db, ids: number[]): Promise<Map<number, { row: JitenDeckRow; deck: JitenDeck }>> {
  const unique = [...new Set(ids)].filter((id) => Number.isInteger(id) && id > 0);
  const out = new Map<number, { row: JitenDeckRow; deck: JitenDeck }>();
  if (!unique.length) return out;
  const rows = await db.select().from(jitenDecks).where(inArray(jitenDecks.deckId, unique));
  const links = await linksByDeck(db, rows.map((r) => r.deckId));
  for (const row of rows) out.set(row.deckId, { row, deck: rowToDeck(row, links.get(row.deckId)) });
  return out;
}

export interface CatalogDeck {
  main: JitenDeck;
  parent: JitenDeck | null;
  row: JitenDeckRow;
}

/** A deck and (for a sub-deck) its series, or null when either isn't mirrored yet. */
export async function getCatalogDeck(db: Db, deckId: number): Promise<CatalogDeck | null> {
  const found = await getCatalogDecks(db, [deckId]);
  const main = found.get(deckId);
  if (!main) return null;
  if (main.row.parentDeckId == null) return { main: main.deck, parent: null, row: main.row };
  const parent = (await getCatalogDecks(db, [main.row.parentDeckId])).get(main.row.parentDeckId);
  return parent ? { main: main.deck, parent: parent.deck, row: main.row } : null;
}

const readyMemo = new WeakMap<object, { at: number; ready: boolean }>();
const READY_TTL_MS = 10 * 60_000;
const NOT_READY_TTL_MS = 60_000;

/** Has the sync run at all? An empty mirror (fresh dev DB) means "use the live API". Memoized per process. */
export async function catalogHasDecks(db: Db): Promise<boolean> {
  const memo = readyMemo.get(db);
  if (memo && Date.now() - memo.at < (memo.ready ? READY_TTL_MS : NOT_READY_TTL_MS)) return memo.ready;
  const [row] = await db.select({ id: jitenDecks.deckId }).from(jitenDecks).where(isNull(jitenDecks.parentDeckId)).limit(1);
  const ready = !!row;
  readyMemo.set(db, { at: Date.now(), ready });
  return ready;
}

/** For tests and the sync job: forget the memoized "is the mirror filled" answer. */
export function resetCatalogMemo(db: Db): void {
  readyMemo.delete(db);
}

const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

/**
 * One local search query, with the API's semantics: top-level decks whose title or
 * alias contains the query, optionally of one Jiten type. Compared in compactTitle
 * form, so case, width, spaces and punctuation don't matter. Whole-title matches rank
 * first, then Jiten's popularity. More than TOO_VAGUE hits keeps only whole-title
 * matches (often none), like Kechimochi's "too vague" rule.
 */
export async function searchCatalog(db: Db, query: string, jitenType?: number): Promise<JitenDeck[]> {
  const needle = compactTitle(query);
  if (!needle) return [];
  const exact = sql<boolean>`position(${`\n${needle}\n`}::text in (${"\n"}::text || ${jitenDecks.searchText} || ${"\n"}::text)) > 0`;
  const rows = await db
    .select({ row: jitenDecks, exact })
    .from(jitenDecks)
    // search_text is only set on top-level decks, so no parent_deck_id filter: leaving it
    // out lets Postgres use the partial trigram index (see the 0022 migration).
    .where(and(jitenType ? eq(jitenDecks.mediaType, jitenType) : undefined, sql`${jitenDecks.searchText} like ${`%${escapeLike(needle)}%`}`))
    .orderBy(sql`${exact} desc`, sql`${jitenDecks.popularityGlobalRank} asc nulls last`, asc(jitenDecks.deckId))
    .limit(TOO_VAGUE + 1);
  const hits = rows.length > TOO_VAGUE ? rows.filter((r) => r.exact).slice(0, TOO_VAGUE) : rows;
  const links = await linksByDeck(db, hits.map((h) => h.row.deckId));
  return hits.map((h) => rowToDeck(h.row, links.get(h.row.deckId)));
}

/**
 * One page of a deck's sub-decks, in Jiten's order. Null when the deck isn't mirrored
 * or its children aren't all in yet (the caller then asks the live API).
 */
export async function catalogSubDecks(
  db: Db,
  deckId: number,
  offset = 0,
  limit = SUBDECK_PAGE,
): Promise<{ parent: JitenDeck; items: JitenDeck[]; total: number } | null> {
  const parent = (await getCatalogDecks(db, [deckId])).get(deckId);
  if (!parent) return null;
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(jitenDecks).where(eq(jitenDecks.parentDeckId, deckId));
  if (!parent.row.hasDetail && n < parent.row.childrenDeckCount) return null;
  const rows = await db
    .select()
    .from(jitenDecks)
    .where(eq(jitenDecks.parentDeckId, deckId))
    .orderBy(sql`${jitenDecks.childOrder} asc nulls last`, asc(jitenDecks.deckId))
    .offset(offset)
    .limit(limit);
  const links = await linksByDeck(db, rows.map((r) => r.deckId));
  return { parent: parent.deck, items: rows.map((r) => rowToDeck(r, links.get(r.deckId))), total: n };
}

// --- Cross-link matching --------------------------------------------------------------

export interface JitenMatch {
  deckId: number;
  url: string;
  stats: JitenStats;
}

/** Of several decks linking to one source id: the right type, top-level, most popular. */
function bestDeck(rows: JitenDeckRow[], type: MediaType): JitenDeckRow | null {
  const fits = rows.filter((r) => jitenTypeFits(r.mediaType, type));
  fits.sort(
    (a, b) =>
      Number(a.parentDeckId != null) - Number(b.parentDeckId != null) ||
      (a.popularityGlobalRank ?? INT_MAX) - (b.popularityGlobalRank ?? INT_MAX) ||
      a.deckId - b.deckId,
  );
  return fits[0] ?? null;
}

const statsTime = (row: JitenDeckRow) => (row.detailSyncedAt ?? row.syncedAt).toISOString();

/**
 * Jiten stats for an item from another source, via the deck whose links point at the
 * same (source, sourceId), e.g. ("anilist", "154587") or ("jikan", "anime:52991").
 */
export async function findJitenMatch(db: Db, source: string, sourceId: string, type: MediaType): Promise<JitenMatch | null> {
  const rows = await db
    .select({ deck: jitenDecks })
    .from(jitenDeckLinks)
    .innerJoin(jitenDecks, eq(jitenDecks.deckId, jitenDeckLinks.deckId))
    .where(and(eq(jitenDeckLinks.source, source), eq(jitenDeckLinks.sourceId, sourceId)));
  const best = bestDeck(rows.map((r) => r.deck), type);
  if (!best) return null;
  const parent = best.parentDeckId != null ? (await getCatalogDecks(db, [best.parentDeckId])).get(best.parentDeckId) : null;
  if (best.parentDeckId != null && !parent) return null;
  return { deckId: best.deckId, url: jitenDeckUrl(best.deckId), stats: jitenStats(rowToDeck(best), parent ? parent.deck : null, statsTime(best)) };
}

/** Batch form of findJitenMatch for the sync's enrichment pass: key `${source}\0${sourceId}`. */
export async function findJitenMatches(
  db: Db,
  items: { source: string; sourceId: string; type: MediaType }[],
): Promise<Map<string, JitenMatch>> {
  const out = new Map<string, JitenMatch>();
  if (!items.length) return out;
  const pairs = items.map((i) => sql`(${i.source}, ${i.sourceId})`);
  const rows = await db
    .select({ source: jitenDeckLinks.source, sourceId: jitenDeckLinks.sourceId, deck: jitenDecks })
    .from(jitenDeckLinks)
    .innerJoin(jitenDecks, eq(jitenDecks.deckId, jitenDeckLinks.deckId))
    .where(sql`(${jitenDeckLinks.source}, ${jitenDeckLinks.sourceId}) in (${sql.join(pairs, sql`, `)})`);
  const byKey = new Map<string, JitenDeckRow[]>();
  for (const r of rows) {
    const k = `${r.source}\u0000${r.sourceId}`;
    byKey.set(k, [...(byKey.get(k) ?? []), r.deck]);
  }
  const chosen = new Map<string, JitenDeckRow>();
  for (const i of items) {
    const k = `${i.source}\u0000${i.sourceId}`;
    const best = bestDeck(byKey.get(k) ?? [], i.type);
    if (best) chosen.set(k, best);
  }
  const parentIds = [...chosen.values()].map((r) => r.parentDeckId).filter((id): id is number => id != null);
  const parents = await getCatalogDecks(db, parentIds);
  for (const [k, row] of chosen) {
    const parent = row.parentDeckId != null ? parents.get(row.parentDeckId) : null;
    if (row.parentDeckId != null && !parent) continue;
    out.set(k, { deckId: row.deckId, url: jitenDeckUrl(row.deckId), stats: jitenStats(rowToDeck(row), parent ? parent.deck : null, statsTime(row)) });
  }
  return out;
}

function channelNameNeedles(channelName: string | null | undefined): string[] {
  const raw = channelName?.trim();
  if (!raw) return [];
  const stripped = raw
    .replace(/\s*[（(][^）)]{1,40}[）)]\s*$/g, "")
    .replace(/\s*[-|｜]\s*.*$/g, "")
    .trim();
  const out = new Set<string>();
  for (const cand of [raw, stripped]) {
    const c = compactTitle(cand);
    if (c.length >= 2) out.add(c);
  }
  return [...out];
}

/**
 * Fallback for YouTube videos not individually indexed on Jiten.moe: match the video's
 * YouTube channel against top-level Jiten YouTube channel decks (media_type = 11) via
 * channelId or exact normalized channel name. Marks `channelBaseline: true`.
 */
export async function findJitenYouTubeChannelFallback(
  db: Db,
  opts: { channelId?: string | null; channelName?: string | null },
): Promise<JitenMatch | null> {
  let matchRow: JitenDeckRow | null = null;

  const cid = opts.channelId?.trim();
  if (cid && /^UC[A-Za-z0-9_-]{20,30}$/.test(cid)) {
    const rows = await db
      .select({ deck: jitenDecks })
      .from(jitenDeckLinks)
      .innerJoin(jitenDecks, eq(jitenDecks.deckId, jitenDeckLinks.deckId))
      .where(
        and(
          eq(jitenDeckLinks.source, "youtube"),
          eq(jitenDeckLinks.sourceId, `channel:${cid}`),
          eq(jitenDecks.mediaType, 11),
          isNull(jitenDecks.parentDeckId),
        ),
      )
      .limit(1);
    matchRow = rows[0]?.deck ?? null;
  }

  if (!matchRow) {
    const needles = channelNameNeedles(opts.channelName);
    if (needles.length > 0) {
      const ytChannels = await db
        .select()
        .from(jitenDecks)
        .where(and(eq(jitenDecks.mediaType, 11), isNull(jitenDecks.parentDeckId)))
        .orderBy(asc(jitenDecks.deckId));
      for (const needle of needles) {
        const hit = ytChannels.find((d) =>
          (d.searchText ?? "").split("\n").some((line) => line === needle),
        );
        if (hit) {
          matchRow = hit;
          break;
        }
      }
    }
  }

  if (!matchRow) return null;
  const stats = jitenStats(rowToDeck(matchRow), null, statsTime(matchRow));
  stats.channelBaseline = true;
  delete stats.runtimeSeconds;
  return { deckId: matchRow.deckId, url: jitenDeckUrl(matchRow.deckId), stats };
}

/** Current stats for linked decks (and their series), for refreshing metadata.jiten. */
export async function statsForDecks(db: Db, deckIds: number[]): Promise<Map<number, JitenStats>> {
  const found = await getCatalogDecks(db, deckIds);
  const parentIds = [...found.values()].map((f) => f.row.parentDeckId).filter((id): id is number => id != null && !found.has(id));
  const parents = await getCatalogDecks(db, parentIds);
  const out = new Map<number, JitenStats>();
  for (const [id, f] of found) {
    const pid = f.row.parentDeckId;
    const parent = pid != null ? (found.get(pid) ?? parents.get(pid)) : null;
    if (pid != null && !parent) continue;
    out.set(id, jitenStats(f.deck, parent ? parent.deck : null, statsTime(f.row)));
  }
  return out;
}
