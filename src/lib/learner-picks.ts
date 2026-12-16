/**
 * Learner-oriented recommendations from the local Jiten.moe mirror (src/db/schema/jiten.ts):
 * the Discover shelves (good first anime, short reads, similar difficulty, challenge
 * yourself) and the title page's "how does this compare" numbers. Everything is read from
 * Postgres; nothing here calls Jiten.
 *
 * Difficulty is Jiten's own 0–5 estimate (difficulty_raw), compared only with titles of the
 * same Jiten media type. It is never mixed with the community vote.
 */
import "server-only";
import { and, asc, between, desc, eq, gte, inArray, isNotNull, isNull, lte, ne, notInArray, or, sql, type SQL } from "drizzle-orm";
import { db as defaultDb, type Db } from "@/db";
import { cacheGet, cacheSet } from "@/lib/cache-store";
import { jitenDeckLinks, jitenDecks, libraryEntries, type MediaType, mediaItems, user, userDismissedMedia, vndbVns } from "@/db/schema";
import { markCover } from "@/lib/adult-cover";
import type { CatalogViewer } from "@/lib/discover-catalog";
import { JITEN_ADULT_GENRE, jitenGenreId } from "@/lib/jiten-genres";
import { mutedTagsOf, type NsfwMode, nsfwModeOf } from "@/lib/nsfw";
import { JITEN_TO_TYPE, jitenDeckUrl, TYPE_TO_JITEN } from "@/lib/sources/jiten-deck";
import { cleanDescription, type JitenStats, type SearchResult, yearFrom } from "@/lib/sources/types";
import { allAgesVns, vnToResult } from "@/lib/sources/vndb";
import { getVnRecords } from "@/lib/vndb-catalog";

/** Keeps a title out of every learner shelf: works translated into Japanese. */
const TRANSLATED_TAG = "Not Originally JP";
/** Tags that also keep it out while 18+ titles are hidden. */
const ADULT_TAGS = ["Nudity", "Incest"];

/** How the viewer's account filters shelves. Left out, everything is as a signed-out visitor sees it. */
export interface ShelfOptions {
  mode?: NsfwMode;
  mutedTags?: string[];
}
/**
 * Jiten relationship types, read off the mirror: on the non-inverse side, 1 means "sequel
 * of" (進撃の巨人２ → 進撃の巨人) and 4 "side story of" (the OVA → the series). Shelves
 * point at a series' first entry, not season 3.
 */
const SEQUEL = 1;
const SIDE_STORY = 4;

/** Plural nouns for "easier than 78% of …", by Jiten media type. */
export const JITEN_TYPE_PLURAL: Record<number, string> = {
  1: "anime",
  2: "dramas",
  3: "movies",
  4: "novels",
  5: "non-fiction books",
  6: "video games",
  7: "visual novels",
  8: "web novels",
  9: "manga",
  10: "audio titles",
  11: "YouTube channels & videos",
};

/** Types with spoken dialogue, where speech speed means something. */
const SPOKEN_TYPES = new Set([1, 2, 3, 10, 11]);

export interface LearnerPick {
  deckId: number;
  /** What a Discover tile adds to the library: the AniList/VNDB/Jikan item when Jiten links one, else the Jiten deck. */
  result: SearchResult;
  difficulty: number | null;
  characterCount: number | null;
  speechSpeed: number | null;
}

const deckColumns = {
  deckId: jitenDecks.deckId,
  mediaType: jitenDecks.mediaType,
  originalTitle: jitenDecks.originalTitle,
  romajiTitle: jitenDecks.romajiTitle,
  englishTitle: jitenDecks.englishTitle,
  coverUrl: jitenDecks.coverUrl,
  description: jitenDecks.description,
  releaseDate: jitenDecks.releaseDate,
  difficultyRaw: jitenDecks.difficultyRaw,
  characterCount: jitenDecks.characterCount,
  speechSpeed: jitenDecks.speechSpeed,
  externalRating: jitenDecks.externalRating,
  tags: jitenDecks.tags,
  genres: jitenDecks.genres,
  relationships: jitenDecks.relationships,
};
export interface DeckRow {
  deckId: number;
  mediaType: number;
  originalTitle: string;
  romajiTitle: string | null;
  englishTitle: string | null;
  coverUrl: string | null;
  description: string | null;
  releaseDate: string | null;
  difficultyRaw: number | null;
  characterCount: number | null;
  speechSpeed: number | null;
  externalRating: number | null;
  tags: { tagId: number; name: string; percentage: number }[] | null;
  genres?: number[] | null;
  relationships: { targetDeckId: number; relationshipType: number; isInverse: boolean }[] | null;
}

const jsonb = (value: unknown) => sql`${JSON.stringify(value)}::jsonb`;

/**
 * Top-level decks worth pointing a learner at: scored, with art, not adult (unless the
 * viewer allows it), none of their muted tags, not a translation, not a recap, and a
 * series' first entry rather than a sequel or side story (unless `series`).
 */
function pickable({ mode = "safe", mutedTags = [], series = false }: ShelfOptions & { series?: boolean } = {}): SQL {
  const tags = sql`coalesce(${jitenDecks.tags}, '[]'::jsonb)`;
  const genres = sql`coalesce(${jitenDecks.genres}, '[]'::jsonb)`;
  const rel = sql`coalesce(${jitenDecks.relationships}, '[]'::jsonb)`;
  return and(
    isNull(jitenDecks.parentDeckId),
    isNotNull(jitenDecks.difficultyRaw),
    isNotNull(jitenDecks.coverUrl),
    ...(mode === "safe" ? [sql`not (${genres} @> ${jsonb([JITEN_ADULT_GENRE])})`] : []),
    ...[TRANSLATED_TAG, ...(mode === "safe" ? ADULT_TAGS : [])].map((name) => sql`not (${tags} @> ${jsonb([{ name }])})`),
    ...mutedTags.map((name) => {
      const genre = jitenGenreId(name);
      return sql`not (exists (select 1 from jsonb_array_elements(${tags}) t where lower(t->>'name') = ${name.toLowerCase()} and (t->>'percentage')::real >= 40)${genre != null ? sql` or ${genres} @> ${jsonb([genre])}` : sql``})`;
    }),
    ...(series
      ? []
      : [
          sql`not (${rel} @> ${jsonb([{ relationshipType: SEQUEL, isInverse: false }])})`,
          sql`not (${rel} @> ${jsonb([{ relationshipType: SIDE_STORY, isInverse: false }])})`,
        ]),
    sql`${jitenDecks.originalTitle} not like '%総集編%'`,
    sql`coalesce(${jitenDecks.englishTitle}, '') not ilike '%recap%'`,
  )!;
}

const notIn = (ids: Set<number>) => (ids.size ? notInArray(jitenDecks.deckId, [...ids]) : undefined);

/** Sources a Discover tile can add, best first: their items carry richer art and metadata than a bare Jiten deck. */
const LINK_PRIORITY = ["anilist", "vndb", "jikan"] as const;

async function toPicks(database: Db, rows: DeckRow[]): Promise<LearnerPick[]> {
  if (!rows.length) return [];
  const links = await database
    .select({ deckId: jitenDeckLinks.deckId, source: jitenDeckLinks.source, sourceId: jitenDeckLinks.sourceId })
    .from(jitenDeckLinks)
    .where(and(inArray(jitenDeckLinks.deckId, rows.map((r) => r.deckId)), inArray(jitenDeckLinks.source, [...LINK_PRIORITY])));
  return rows.map((row) => {
    const mine = links.filter((l) => l.deckId === row.deckId && l.sourceId);
    const link = LINK_PRIORITY.map((s) => mine.find((l) => l.source === s)).find(Boolean);
    const title = row.englishTitle || row.romajiTitle || row.originalTitle;
    const adult = row.genres?.includes(JITEN_ADULT_GENRE) ?? false;
    return {
      deckId: row.deckId,
      result: {
        source: (link?.source ?? "jiten") as SearchResult["source"],
        sourceId: link?.sourceId ?? String(row.deckId),
        mediaType: JITEN_TO_TYPE[row.mediaType] ?? "other",
        title,
        titleNative: row.originalTitle !== title ? row.originalTitle : null,
        coverUrl: markCover(row.coverUrl, { adult, explicit: adult }),
        bannerUrl: null,
        year: yearFrom(row.releaseDate),
        description: cleanDescription(row.description, 400),
        externalUrl: jitenDeckUrl(row.deckId),
        totalAmount: null,
        totalUnit: null,
        badges: { deckId: row.deckId, difficulty: row.difficultyRaw, characterCount: row.characterCount, speechSpeed: row.speechSpeed || null, ...(adult ? { adult: true } : {}) },
      },
      difficulty: row.difficultyRaw,
      characterCount: row.characterCount,
      speechSpeed: row.speechSpeed,
    };
  });
}

const VN_CHECK_TTL_MS = 24 * 60 * 60 * 1000;

/**
 * Applies the viewer's adult setting to visual novels, going by VNDB: Jiten's own flags miss
 * a lot of adult games. With 18+ titles hidden, only VNs known to be all-ages with a safe
 * cover stay: from the local mirror, or for ones it doesn't have yet a cached VNDB lookup,
 * and it fails closed (no answer, no VN). Otherwise everything stays and covers get the
 * right mark, unknown ones being treated as explicit. Muted VNDB tags drop a VN either way.
 */
async function gateVns(picks: LearnerPick[], { mode = "safe", mutedTags = [] }: ShelfOptions, database: Db): Promise<LearnerPick[]> {
  const isVn = (p: LearnerPick) => p.result.mediaType === "visual_novel";
  if (!picks.some(isVn)) return picks;
  const ids = picks.filter((p) => isVn(p) && p.result.source === "vndb").map((p) => p.result.sourceId);
  const mirrored = await getVnRecords(ids, database);
  const unknown = ids.filter((id) => !mirrored.has(id)).sort();

  let confirmed = new Set<string>();
  if (mode === "safe" && unknown.length) {
    const key = `vn-all-ages:v2:${unknown.join(",")}`;
    const cached = await cacheGet<string[]>(key, VN_CHECK_TTL_MS).catch(() => undefined);
    if (cached) confirmed = new Set(cached);
    else {
      try {
        confirmed = await allAgesVns(unknown);
        cacheSet(key, [...confirmed]).catch((err) => console.error("[learner-picks] failed to cache VN check:", err));
      } catch (err) {
        console.warn("[learner-picks] VNDB all-ages check failed:", err instanceof Error ? err.message : err);
      }
    }
  }

  const muted = new Set(mutedTags.map((t) => t.toLowerCase()));
  return picks.flatMap((p) => {
    if (!isVn(p)) return [p];
    const vn = p.result.source === "vndb" ? mirrored.get(p.result.sourceId) : undefined;
    if (vn?.tags.some((t) => muted.has(t.name.toLowerCase()))) return [];
    if (mode === "safe") {
      const ok = vn ? !vn.isAdult && !vn.explicitCover : confirmed.has(p.result.sourceId);
      if (!ok) return [];
      return [vn ? { ...p, result: { ...p.result, badges: { ...p.result.badges, voicedLevel: vn.voicedLevel } } } : p];
    }
    const adult = vn?.isAdult ?? true;
    const coverUrl = markCover(p.result.coverUrl, { adult, explicit: vn?.explicitCover ?? true });
    return [{ ...p, result: { ...p.result, coverUrl, badges: { ...p.result.badges, voicedLevel: vn?.voicedLevel, ...(vn?.isAdult ? { adult: true } : {}) } } }];
  });
}

/** Weighted overlap of two decks' tags: the sum of the smaller percentage of every tag they share, over 100. */
export function tagOverlap(a: DeckRow["tags"], b: DeckRow["tags"]): number {
  if (!a?.length || !b?.length) return 0;
  const theirs = new Map(b.map((t) => [t.name, t.percentage]));
  let score = 0;
  for (const t of a) {
    const p = theirs.get(t.name);
    if (p != null) score += Math.min(t.percentage, p) / 100;
  }
  return score;
}

/** Decks related to `row` either way (its sequels, its source, what lists it as a sequel). */
function unrelatedTo(row: Pick<DeckRow, "deckId" | "relationships">): SQL {
  const targets = (row.relationships ?? []).map((r) => r.targetDeckId).filter((id) => Number.isInteger(id));
  return and(
    ne(jitenDecks.deckId, row.deckId),
    targets.length ? notInArray(jitenDecks.deckId, targets) : undefined,
    sql`not (coalesce(${jitenDecks.relationships}, '[]'::jsonb) @> ${jsonb([{ targetDeckId: row.deckId }])})`,
  )!;
}

/** Candidates ranked by how much they share with `anchor`, then by rating. Ones sharing nothing are dropped. */
function rankBySimilarity(anchor: DeckRow, rows: DeckRow[], limit: number): DeckRow[] {
  return rows
    .map((r) => ({ r, overlap: tagOverlap(anchor.tags, r.tags) }))
    .filter((x) => x.overlap > 0)
    .sort((a, b) => b.overlap + (b.r.externalRating ?? 0) / 100 - (a.overlap + (a.r.externalRating ?? 0) / 100))
    .slice(0, limit)
    .map((x) => x.r);
}

// --- The signed-in learner ---------------------------------------------------------------

export interface LearnerProfile {
  /** Every Jiten deck (and series) already in their library, to keep out of recommendations. */
  owned: Set<number>;
  /** Median Jiten difficulty of what they've finished (or are reading/watching, with too few finished). */
  level: number | null;
  /** How many titles the level is based on. */
  levelBasis: number;
  /** Jiten media types they spend their library on, most first. */
  jitenTypes: number[];
  /** Their most recently finished title that the mirror has, for "Similar difficulty to …". */
  anchor: Anchor | null;
  /** What "Because you liked…" goes by: titles rated 8 or higher, then the latest finished, up to five. */
  anchors: Anchor[];
  /** "vndb:v11"-style keys of everything in the library. */
  ownedKeys: Set<string>;
  /** Decks (series included) and keys of what they finished. */
  finished: Set<number>;
  finishedKeys: Set<string>;
  /** Titles they said they aren't interested in. */
  dismissed: Set<number>;
  dismissedKeys: Set<string>;
}

interface Anchor {
  title: string;
  titleNative: string | null;
  row: DeckRow;
}

const MAX_ANCHORS = 5;

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

export async function getLearnerProfile(userId: string, database: Db = defaultDb): Promise<LearnerProfile> {
  const entries = await database
    .select({
      status: libraryEntries.status,
      rating: libraryEntries.rating,
      finishedAt: libraryEntries.finishedAt,
      updatedAt: libraryEntries.updatedAt,
      title: mediaItems.title,
      titleNative: mediaItems.titleNative,
      type: mediaItems.type,
      source: mediaItems.source,
      sourceId: mediaItems.sourceId,
      metadata: mediaItems.metadata,
    })
    .from(libraryEntries)
    .innerJoin(mediaItems, eq(mediaItems.id, libraryEntries.mediaItemId))
    .where(eq(libraryEntries.userId, userId));

  const owned = new Set<number>();
  const finished = new Set<number>();
  const ownedKeys = new Set<string>();
  const finishedKeys = new Set<string>();
  const pairs: SQL[] = [];
  for (const e of entries) {
    const done = e.status === "finished";
    const own = (deckId: number) => {
      owned.add(deckId);
      if (done) finished.add(deckId);
    };
    const j = jitenOfMetadata(e.metadata);
    if (j) {
      own(j.deckId);
      if (j.parentDeckId) own(j.parentDeckId);
    }
    if (e.source === "manual" || !e.sourceId) continue;
    const key = `${e.source}:${e.sourceId}`;
    ownedKeys.add(key);
    if (done) finishedKeys.add(key);
    if (e.source === "jiten" && /^\d+$/.test(e.sourceId)) own(Number(e.sourceId));
    else pairs.push(sql`(${e.source}, ${e.sourceId})`);
  }
  const dismissedRows = await database.select().from(userDismissedMedia).where(eq(userDismissedMedia.userId, userId));
  const dismissed = new Set(dismissedRows.map((r) => r.deckId).filter((id): id is number => id != null));
  const dismissedKeys = new Set(dismissedRows.map((r) => `${r.source}:${r.sourceId}`));
  if (pairs.length) {
    const linked = await database
      .select({ deckId: jitenDeckLinks.deckId, source: jitenDeckLinks.source, sourceId: jitenDeckLinks.sourceId })
      .from(jitenDeckLinks)
      .where(sql`(${jitenDeckLinks.source}, ${jitenDeckLinks.sourceId}) in (${sql.join(pairs, sql`, `)})`);
    for (const l of linked) {
      owned.add(l.deckId);
      if (finishedKeys.has(`${l.source}:${l.sourceId}`)) finished.add(l.deckId);
    }
  }

  // Level: what they've finished; with fewer than three of those, what they're in the middle of too.
  const scored = (statuses: string[]) =>
    entries.filter((e) => statuses.includes(e.status)).map((e) => jitenOfMetadata(e.metadata)?.difficulty).filter((d): d is number => typeof d === "number");
  let basis = scored(["finished"]);
  if (basis.length < 3) basis = scored(["finished", "active"]);
  const level = basis.length >= 3 ? Math.round(median(basis) * 100) / 100 : null;

  const typeCounts = new Map<number, number>();
  for (const e of entries) {
    if (e.status === "planning" || e.status === "dropped") continue;
    const t = TYPE_TO_JITEN[e.type];
    if (t) typeCounts.set(t, (typeCounts.get(t) ?? 0) + 1);
  }
  const jitenTypes = [...typeCounts.entries()].sort((a, b) => b[1] - a[1]).map(([t]) => t);

  // Anchors: what they rated highly (most recent first), then whatever they finished last.
  const when = (e: (typeof entries)[number]) => e.finishedAt ?? e.updatedAt.toISOString();
  const done = entries.filter((e) => e.status === "finished" && jitenOfMetadata(e.metadata)).sort((a, b) => when(b).localeCompare(when(a)));
  const loved = entries.filter((e) => (e.rating ?? 0) >= 8 && e.status !== "dropped" && jitenOfMetadata(e.metadata)).sort((a, b) => when(b).localeCompare(when(a)));
  const seriesOf = (e: (typeof entries)[number]) => {
    const j = jitenOfMetadata(e.metadata)!;
    return j.parentDeckId ?? j.deckId;
  };
  const candidates = [...done.slice(0, 5), ...loved.slice(0, 10)];
  const rows = candidates.length
    ? ((await database.select(deckColumns).from(jitenDecks).where(inArray(jitenDecks.deckId, [...new Set(candidates.map(seriesOf))]))) as DeckRow[])
    : [];
  const byId = new Map(rows.filter((r) => r.difficultyRaw != null).map((r) => [r.deckId, r]));
  const toAnchor = (e: (typeof entries)[number]): Anchor | null => {
    const row = byId.get(seriesOf(e));
    return row ? { title: e.title, titleNative: e.titleNative, row } : null;
  };
  const anchor = done.slice(0, 5).map(toAnchor).find(Boolean) ?? null;
  const anchors = [...new Map([...loved, ...done].map(toAnchor).filter((a): a is Anchor => a != null).map((a) => [a.row.deckId, a])).values()].slice(0, MAX_ANCHORS);

  return { owned, level, levelBasis: basis.length, jitenTypes, anchor, anchors, ownedKeys, finished, finishedKeys, dismissed, dismissedKeys };
}

/** Everything the catalogue query needs to know about a signed-in member. */
export async function getCatalogViewer(
  member: { id: string; nsfwMode?: string | null; showAdultCovers?: boolean | null; mutedTags?: unknown },
  database: Db = defaultDb,
): Promise<CatalogViewer & { profile: LearnerProfile }> {
  const profile = await getLearnerProfile(member.id, database);
  return {
    profile,
    mode: nsfwModeOf(member),
    mutedTags: mutedTagsOf(member),
    level: profile.level,
    ownedDecks: profile.owned,
    ownedKeys: profile.ownedKeys,
    finishedDecks: profile.finished,
    finishedKeys: profile.finishedKeys,
  };
}

function jitenOfMetadata(metadata: Record<string, unknown> | null): JitenStats | null {
  const j = metadata?.jiten;
  return j && typeof j === "object" && typeof (j as JitenStats).deckId === "number" ? (j as JitenStats) : null;
}

// --- Discover shelves --------------------------------------------------------------------

const SHELF = 20;

/** Anime with low Jiten difficulty and slower-than-usual speech, best rated first. */
export async function goodFirstAnime(owned = new Set<number>(), database: Db = defaultDb, opts: ShelfOptions = {}): Promise<LearnerPick[]> {
  const rows = await database
    .select(deckColumns)
    .from(jitenDecks)
    .where(
      and(
        pickable(opts),
        eq(jitenDecks.mediaType, 1),
        lte(jitenDecks.difficultyRaw, 2.2),
        between(jitenDecks.speechSpeed, 1, 330),
        gte(jitenDecks.characterCount, 8_000),
        gte(jitenDecks.externalRating, 70),
        notIn(owned),
      ),
    )
    .orderBy(desc(jitenDecks.externalRating), asc(jitenDecks.difficultyRaw))
    .limit(SHELF);
  return toPicks(database, rows as DeckRow[]);
}

/**
 * Finishable in a weekend: novels, web novels, visual novels and manga of up to four
 * volumes between 5,000 and 50,000 characters. Only ones with
 * an AniList or VNDB entry, and ratings under 99: a perfect score there means a handful of
 * votes, which is how obscure titles otherwise top the list.
 */
export async function shortReads(owned = new Set<number>(), database: Db = defaultDb, opts: ShelfOptions = {}): Promise<LearnerPick[]> {
  const rows = await database
    .select(deckColumns)
    .from(jitenDecks)
    .where(
      and(
        pickable(opts),
        inArray(jitenDecks.mediaType, [4, 7, 8, 9]),
        or(ne(jitenDecks.mediaType, 9), lte(jitenDecks.childrenDeckCount, 4)),
        between(jitenDecks.characterCount, 5_000, 50_000),
        between(jitenDecks.externalRating, 60, 98),
        sql`exists (select 1 from ${jitenDeckLinks} where ${jitenDeckLinks.deckId} = ${jitenDecks.deckId} and ${jitenDeckLinks.source} in ('anilist', 'vndb'))`,
        notIn(owned),
      ),
    )
    .orderBy(desc(jitenDecks.externalRating))
    .limit(SHELF * 2);
  return (await gateVns(await toPicks(database, rows as DeckRow[]), opts, database)).slice(0, SHELF);
}

/** Same type as the anchor, within a quarter point of its difficulty, most alike first. */
export async function similarDifficulty(anchor: DeckRow, owned = new Set<number>(), database: Db = defaultDb, opts: ShelfOptions = {}): Promise<LearnerPick[]> {
  const d = anchor.difficultyRaw!;
  const rows = await database
    .select(deckColumns)
    .from(jitenDecks)
    .where(
      and(
        pickable(opts),
        eq(jitenDecks.mediaType, anchor.mediaType),
        between(jitenDecks.difficultyRaw, d - 0.25, d + 0.25),
        gte(jitenDecks.externalRating, 60),
        unrelatedTo(anchor),
        notIn(owned),
      ),
    )
    .orderBy(desc(jitenDecks.externalRating))
    .limit(150);
  return (await gateVns(await toPicks(database, rankBySimilarity(anchor, rows as DeckRow[], SHELF * 2)), opts, database)).slice(0, SHELF);
}

/** Well-rated titles a little above the learner's level, in the types they read and watch. */
export async function challengePicks(profile: Pick<LearnerProfile, "level" | "jitenTypes" | "owned"> & { dismissed?: Set<number> }, database: Db = defaultDb, opts: ShelfOptions = {}): Promise<LearnerPick[]> {
  if (profile.level == null) return [];
  const types = profile.jitenTypes.slice(0, 3);
  const rows = await database
    .select(deckColumns)
    .from(jitenDecks)
    .where(
      and(
        pickable(opts),
        types.length ? inArray(jitenDecks.mediaType, types) : inArray(jitenDecks.mediaType, [1, 4, 7, 9]),
        between(jitenDecks.difficultyRaw, profile.level + 0.2, profile.level + 0.7),
        gte(jitenDecks.externalRating, 72),
        notIn(new Set([...profile.owned, ...(profile.dismissed ?? [])])),
      ),
    )
    .orderBy(desc(jitenDecks.externalRating))
    .limit(SHELF * 2);
  return (await gateVns(await toPicks(database, rows as DeckRow[]), opts, database)).slice(0, SHELF);
}

// --- Because you liked… ------------------------------------------------------------------

export interface TastePick extends LearnerPick {
  /** The liked title it has most in common with. */
  because: string;
}

/**
 * Picks from everything the learner liked rather than their latest title: candidates in the
 * media they spend time on, near their level, ranked by how much they share with each liked
 * title (its own tags count in full, the taste they add up to a little).
 */
export async function tastePicks(profile: LearnerProfile, database: Db = defaultDb, opts: ShelfOptions = {}): Promise<TastePick[]> {
  const anchors = profile.anchors;
  if (!anchors.length) return [];
  const levels = anchors.map((a) => a.row.difficultyRaw!);
  const low = Math.min(...levels, profile.level ?? Infinity) - 0.4;
  const high = Math.max(...levels, profile.level ?? -Infinity) + 0.4;
  const types = [...new Set([...anchors.map((a) => a.row.mediaType), ...profile.jitenTypes.slice(0, 3)])];
  const taste = mergeTags(anchors.map((a) => a.row.tags));

  const pools = await Promise.all(
    types.map((type) =>
      database
        .select(deckColumns)
        .from(jitenDecks)
        .where(
          and(
            pickable(opts),
            eq(jitenDecks.mediaType, type),
            between(jitenDecks.difficultyRaw, low, high),
            between(jitenDecks.externalRating, 65, 98),
            ...anchors.map((a) => unrelatedTo(a.row)),
            notIn(new Set([...profile.owned, ...profile.dismissed])),
          ),
        )
        .orderBy(desc(jitenDecks.externalRating))
        .limit(150),
    ),
  );
  const ranked = (pools.flat() as DeckRow[])
    .map((row) => {
      const best = anchors.map((a) => ({ a, overlap: tagOverlap(a.row.tags, row.tags) })).sort((x, y) => y.overlap - x.overlap)[0];
      return { row, because: best.a.title, overlap: best.overlap, score: best.overlap + tagOverlap(taste, row.tags) * 0.5 + (row.externalRating ?? 0) / 100 };
    })
    .filter((x) => x.overlap > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, SHELF * 2);
  const because = new Map(ranked.map((r) => [r.row.deckId, r.because]));
  const picks = await gateVns(await toPicks(database, ranked.map((r) => r.row)), opts, database);
  return picks.slice(0, SHELF).map((p) => ({ ...p, because: because.get(p.deckId)! }));
}

/** Each tag's average share across the liked titles. */
function mergeTags(all: DeckRow["tags"][]): DeckRow["tags"] {
  const sums = new Map<string, { tagId: number; name: string; percentage: number }>();
  for (const tags of all) {
    for (const t of tags ?? []) {
      const s = sums.get(t.name) ?? { tagId: t.tagId, name: t.name, percentage: 0 };
      sums.set(t.name, { ...s, percentage: s.percentage + t.percentage / all.length });
    }
  }
  return [...sums.values()];
}

// --- Next in series -----------------------------------------------------------------------

/**
 * Sequels of what the learner finished that aren't in their library: decks Jiten marks as
 * "sequel of" a finished one, and official sequels VNDB lists for finished visual novels.
 */
export async function nextInSeries(profile: LearnerProfile, database: Db = defaultDb, opts: ShelfOptions = {}): Promise<LearnerPick[]> {
  const skipDecks = new Set([...profile.owned, ...profile.dismissed]);
  const finished = [...profile.finished];
  const rows = finished.length
    ? await database
        .select(deckColumns)
        .from(jitenDecks)
        .where(
          and(
            pickable({ ...opts, series: true }),
            sql`exists (select 1 from jsonb_array_elements(coalesce(${jitenDecks.relationships}, '[]'::jsonb)) r
              where (r->>'relationshipType')::int = ${SEQUEL} and not (r->>'isInverse')::boolean
                and (r->>'targetDeckId')::int in (${sql.join(finished.map((id) => sql`${id}`), sql`, `)}))`,
            notIn(skipDecks),
          ),
        )
        .orderBy(asc(jitenDecks.releaseDate))
        .limit(SHELF)
    : [];
  const picks = await gateVns(await toPicks(database, rows as DeckRow[]), opts, database);

  const finishedVns = [...profile.finishedKeys].filter((k) => k.startsWith("vndb:")).map((k) => k.slice(5));
  if (finishedVns.length) {
    const sources = await database.select({ relations: vndbVns.relations }).from(vndbVns).where(inArray(vndbVns.vndbId, finishedVns));
    const have = new Set(picks.map((p) => `${p.result.source}:${p.result.sourceId}`));
    const next = [...new Set(sources.flatMap((s) => s.relations.filter((r) => r.relation === "seq" && r.official).map((r) => r.id)))].filter(
      (id) => !have.has(`vndb:${id}`) && !profile.ownedKeys.has(`vndb:${id}`) && !profile.dismissedKeys.has(`vndb:${id}`),
    );
    const muted = new Set((opts.mutedTags ?? []).map((t) => t.toLowerCase()));
    for (const vn of (await getVnRecords(next, database)).values()) {
      if ((opts.mode ?? "safe") === "safe" && (vn.isAdult || vn.explicitCover)) continue;
      if (vn.tags.some((t) => muted.has(t.name.toLowerCase()))) continue;
      const result = vnToResult(vn);
      // No deck, so its own negative key: these never collide with Jiten's ids.
      picks.push({ deckId: -Number(vn.vndbId.slice(1)), result: { ...result, badges: { voicedLevel: vn.voicedLevel, ...(vn.isAdult ? { adult: true } : {}) } }, difficulty: null, characterCount: null, speechSpeed: null });
    }
  }
  return picks.slice(0, SHELF);
}

export interface CommunityFinish {
  mediaItemId: string;
  slug: string | null;
  title: string;
  titleNative?: string | null;
  coverUrl: string | null;
  type: MediaType;
  by: string;
}

/** Videos, podcasts and news clips are finished by the dozen; this rail is for titles. */
const COMMUNITY_TYPES: MediaType[] = ["anime", "manga", "light_novel", "visual_novel", "movie", "series", "book", "graded_reader", "drama_cd", "game"];
const PER_MEMBER = 3;

/** The latest titles public, non-demo members marked finished: one tile per title, a few per member. */
export async function recentlyFinishedByCommunity(limit = 16, database: Db = defaultDb): Promise<CommunityFinish[]> {
  const rows = await database
    .select({
      mediaItemId: mediaItems.id,
      slug: mediaItems.slug,
      title: mediaItems.title,
      titleNative: mediaItems.titleNative,
      coverUrl: mediaItems.coverUrl,
      type: mediaItems.type,
      metadata: mediaItems.metadata,
      userId: user.id,
      by: user.name,
    })
    .from(libraryEntries)
    .innerJoin(user, eq(user.id, libraryEntries.userId))
    .innerJoin(mediaItems, eq(mediaItems.id, libraryEntries.mediaItemId))
    .where(
      and(
        eq(libraryEntries.status, "finished"),
        eq(user.publicProfile, true),
        eq(user.isDemo, false),
        eq(user.banned, false),
        ne(mediaItems.source, "manual"),
        inArray(mediaItems.type, COMMUNITY_TYPES),
      ),
    )
    .orderBy(sql`coalesce(${libraryEntries.finishedAt}::timestamptz, ${libraryEntries.updatedAt}) desc`)
    .limit(limit * 4);
  const seen = new Set<string>();
  const perMember = new Map<string, number>();
  const out: CommunityFinish[] = [];
  for (const r of rows) {
    if (seen.has(r.mediaItemId) || r.metadata?.adult === true || (perMember.get(r.userId) ?? 0) >= PER_MEMBER) continue;
    seen.add(r.mediaItemId);
    perMember.set(r.userId, (perMember.get(r.userId) ?? 0) + 1);
    out.push({ mediaItemId: r.mediaItemId, slug: r.slug, title: r.title, coverUrl: r.coverUrl, type: r.type, by: r.by.split(" ")[0] });
    if (out.length >= limit) break;
  }
  return out;
}

// --- Title pages -------------------------------------------------------------------------

export interface TitleComparison {
  /** Jiten media type the comparisons are within. */
  jitenType: number;
  /** "anime", "visual novels", … */
  typePlural: string;
  /** Share (0–100) of same-type titles Jiten rates harder. Null without a difficulty or a big enough pool. */
  easierThan: number | null;
  /** Share (0–100) of same-type titles with faster speech. Anime, dramas and movies only. */
  slowerThan: number | null;
  /** Same type, sharing tags, at least 0.3 easier. */
  easier: LearnerPick[];
  /** Same type, within 0.25, most alike first. */
  similar: LearnerPick[];
  /** Same type, sharing tags, 0.3 to 1.0 harder: the next step. */
  harder: LearnerPick[];
}

/** Fewer same-type titles than this and a percentage says more about the sample than the title. */
const MIN_POOL = 50;

export async function getTitleComparison(stats: JitenStats, itemType: MediaType, database: Db = defaultDb, opts: ShelfOptions = {}): Promise<TitleComparison | null> {
  const seriesId = stats.parentDeckId ?? stats.deckId;
  const [row] = await database.select(deckColumns).from(jitenDecks).where(eq(jitenDecks.deckId, seriesId)).limit(1);
  const jitenType = row?.mediaType ?? TYPE_TO_JITEN[itemType];
  if (!jitenType) return null;

  const difficulty = stats.difficulty ?? row?.difficultyRaw ?? null;
  const speech = SPOKEN_TYPES.has(jitenType) ? (stats.speechSpeed ?? row?.speechSpeed ?? null) : null;

  const sameType = and(isNull(jitenDecks.parentDeckId), eq(jitenDecks.mediaType, jitenType));
  const [counts] = await database
    .select({
      scored: sql<number>`count(*) filter (where ${jitenDecks.difficultyRaw} is not null)`.mapWith(Number),
      harder: difficulty != null ? sql<number>`count(*) filter (where ${jitenDecks.difficultyRaw} > ${difficulty})`.mapWith(Number) : sql<number>`0`.mapWith(Number),
      spoken: sql<number>`count(*) filter (where ${jitenDecks.speechSpeed} > 0)`.mapWith(Number),
      faster: speech != null ? sql<number>`count(*) filter (where ${jitenDecks.speechSpeed} > ${speech})`.mapWith(Number) : sql<number>`0`.mapWith(Number),
    })
    .from(jitenDecks)
    .where(sameType);

  const pct = (part: number, whole: number) => Math.round((part / whole) * 100);
  const easierThan = difficulty != null && counts.scored >= MIN_POOL ? pct(counts.harder, counts.scored) : null;
  const slowerThan = speech != null && speech > 0 && counts.spoken >= MIN_POOL ? pct(counts.faster, counts.spoken) : null;

  const anchor = row as DeckRow | undefined;
  const near = async (min: number, max: number): Promise<LearnerPick[]> => {
    if (!anchor) return [];
    const rows = await database
      .select(deckColumns)
      .from(jitenDecks)
      .where(
        and(
          pickable(opts),
          eq(jitenDecks.mediaType, jitenType),
          between(jitenDecks.difficultyRaw, min, max),
          gte(jitenDecks.externalRating, 60),
          unrelatedTo(anchor),
        ),
      )
      .orderBy(desc(jitenDecks.externalRating))
      .limit(150);
    return (await gateVns(await toPicks(database, rankBySimilarity(anchor, rows as DeckRow[], 16)), opts, database)).slice(0, 8);
  };
  const [easier, similar, harder] =
    difficulty != null
      ? await Promise.all([near(difficulty - 1.2, difficulty - 0.3), near(difficulty - 0.25, difficulty + 0.25), near(difficulty + 0.3, difficulty + 1)])
      : [[], [], []];

  return { jitenType, typePlural: JITEN_TYPE_PLURAL[jitenType] ?? "titles", easierThan, slowerThan, easier, similar, harder };
}

/** Picks that already have a shared media item (so a public /titles page), keyed by deck id. */
export async function existingItemsFor(picks: LearnerPick[], database: Db = defaultDb): Promise<Map<number, { id: string; slug: string | null; title: string; metadata: Record<string, unknown> | null }>> {
  const out = new Map<number, { id: string; slug: string | null; title: string; metadata: Record<string, unknown> | null }>();
  if (!picks.length) return out;
  const pairs = picks.map((p) => sql`(${p.result.source}, ${p.result.sourceId})`);
  const rows = await database
    .select({ id: mediaItems.id, slug: mediaItems.slug, title: mediaItems.title, metadata: mediaItems.metadata, source: mediaItems.source, sourceId: mediaItems.sourceId })
    .from(mediaItems)
    .where(sql`(${mediaItems.source}::text, ${mediaItems.sourceId}) in (${sql.join(pairs, sql`, `)})`);
  for (const p of picks) {
    const hit = rows.find((r) => r.source === p.result.source && r.sourceId === p.result.sourceId);
    if (hit && hit.metadata?.adult !== true) out.set(p.deckId, { id: hit.id, slug: hit.slug, title: hit.title, metadata: hit.metadata });
  }
  return out;
}

export interface OwnedMediaKeys {
  mediaItemIds: Set<string>;
  sourceKeys: Set<string>;
}

/** Fast lookup set for dimming items already in the user's library across /discover rails. */
export async function getUserOwnedMediaKeys(userId: string, database: Db = defaultDb): Promise<OwnedMediaKeys> {
  const rows = await database
    .select({
      mediaItemId: mediaItems.id,
      source: mediaItems.source,
      sourceId: mediaItems.sourceId,
      metadata: mediaItems.metadata,
    })
    .from(libraryEntries)
    .innerJoin(mediaItems, eq(mediaItems.id, libraryEntries.mediaItemId))
    .where(eq(libraryEntries.userId, userId));

  const mediaItemIds = new Set<string>();
  const sourceKeys = new Set<string>();
  for (const r of rows) {
    mediaItemIds.add(r.mediaItemId);
    if (r.source && r.sourceId) sourceKeys.add(`${r.source}:${r.sourceId}`);
    const jitenDeckId = (r.metadata?.jiten as { deckId?: number } | undefined)?.deckId;
    if (typeof jitenDeckId === "number") sourceKeys.add(`jiten:${jitenDeckId}`);
  }
  return { mediaItemIds, sourceKeys };
}
