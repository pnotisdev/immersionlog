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
import { and, asc, between, desc, eq, gte, inArray, isNotNull, isNull, lte, ne, notInArray, sql, type SQL } from "drizzle-orm";
import { db as defaultDb, type Db } from "@/db";
import { cacheGet, cacheSet } from "@/lib/cache-store";
import { jitenDeckLinks, jitenDecks, libraryEntries, type MediaType, mediaItems, user } from "@/db/schema";
import { JITEN_TO_TYPE, jitenDeckUrl, TYPE_TO_JITEN } from "@/lib/sources/jiten-deck";
import { cleanDescription, type JitenStats, type SearchResult, yearFrom } from "@/lib/sources/types";
import { allAgesVns } from "@/lib/sources/vndb";

/** Jiten genre 18 is erotica (Rance, Muramasa, the Viper series). */
const ADULT_GENRE = 18;
/** Tags that keep a title out of every learner shelf: adult content, and works translated into Japanese. */
const EXCLUDED_TAGS = ["Nudity", "Incest", "Not Originally JP"];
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
};

/** Types with spoken dialogue, where speech speed means something. */
const SPOKEN_TYPES = new Set([1, 2, 3]);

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
  relationships: jitenDecks.relationships,
};
interface DeckRow {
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
  relationships: { targetDeckId: number; relationshipType: number; isInverse: boolean }[] | null;
}

const jsonb = (value: unknown) => sql`${JSON.stringify(value)}::jsonb`;

/**
 * Top-level decks worth pointing a learner at: scored, with art, not adult, not a
 * translation, not a recap, and a series' first entry rather than a sequel or side story.
 */
function pickable(): SQL {
  const tags = sql`coalesce(${jitenDecks.tags}, '[]'::jsonb)`;
  const rel = sql`coalesce(${jitenDecks.relationships}, '[]'::jsonb)`;
  return and(
    isNull(jitenDecks.parentDeckId),
    isNotNull(jitenDecks.difficultyRaw),
    isNotNull(jitenDecks.coverUrl),
    sql`not (coalesce(${jitenDecks.genres}, '[]'::jsonb) @> ${jsonb([ADULT_GENRE])})`,
    ...EXCLUDED_TAGS.map((name) => sql`not (${tags} @> ${jsonb([{ name }])})`),
    sql`not (${rel} @> ${jsonb([{ relationshipType: SEQUEL, isInverse: false }])})`,
    sql`not (${rel} @> ${jsonb([{ relationshipType: SIDE_STORY, isInverse: false }])})`,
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
    return {
      deckId: row.deckId,
      result: {
        source: (link?.source ?? "jiten") as SearchResult["source"],
        sourceId: link?.sourceId ?? String(row.deckId),
        mediaType: JITEN_TO_TYPE[row.mediaType] ?? "other",
        title,
        titleNative: row.originalTitle !== title ? row.originalTitle : null,
        coverUrl: row.coverUrl,
        bannerUrl: null,
        year: yearFrom(row.releaseDate),
        description: cleanDescription(row.description, 400),
        externalUrl: jitenDeckUrl(row.deckId),
        totalAmount: null,
        totalUnit: null,
      },
      difficulty: row.difficultyRaw,
      characterCount: row.characterCount,
      speechSpeed: row.speechSpeed,
    };
  });
}

const VN_CHECK_TTL_MS = 24 * 60 * 60 * 1000;

/**
 * Drops visual novels VNDB doesn't confirm as having an all-ages release with a safe cover
 * (allAgesVns), and VNs Jiten doesn't link to VNDB at all: Jiten's own tags miss a lot of
 * adult games. Fails closed: if VNDB can't be reached, the shelf goes without VNs.
 */
async function withoutAdultVns(picks: LearnerPick[]): Promise<LearnerPick[]> {
  if (!picks.some((p) => p.result.mediaType === "visual_novel")) return picks;
  const ids = picks
    .filter((p) => p.result.mediaType === "visual_novel" && p.result.source === "vndb")
    .map((p) => p.result.sourceId)
    .sort();
  let ok = new Set<string>();
  if (ids.length) {
    const key = `vn-all-ages:v1:${ids.join(",")}`;
    const cached = await cacheGet<string[]>(key, VN_CHECK_TTL_MS).catch(() => undefined);
    if (cached) ok = new Set(cached);
    else {
      try {
        ok = await allAgesVns(ids);
        cacheSet(key, [...ok]).catch((err) => console.error("[learner-picks] failed to cache VN check:", err));
      } catch (err) {
        console.warn("[learner-picks] VNDB all-ages check failed:", err instanceof Error ? err.message : err);
      }
    }
  }
  return picks.filter((p) => p.result.mediaType !== "visual_novel" || (p.result.source === "vndb" && ok.has(p.result.sourceId)));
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
  anchor: { title: string; row: DeckRow } | null;
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

export async function getLearnerProfile(userId: string, database: Db = defaultDb): Promise<LearnerProfile> {
  const entries = await database
    .select({
      status: libraryEntries.status,
      finishedAt: libraryEntries.finishedAt,
      updatedAt: libraryEntries.updatedAt,
      title: mediaItems.title,
      type: mediaItems.type,
      source: mediaItems.source,
      sourceId: mediaItems.sourceId,
      metadata: mediaItems.metadata,
    })
    .from(libraryEntries)
    .innerJoin(mediaItems, eq(mediaItems.id, libraryEntries.mediaItemId))
    .where(eq(libraryEntries.userId, userId));

  const owned = new Set<number>();
  const pairs: SQL[] = [];
  for (const e of entries) {
    const j = jitenOfMetadata(e.metadata);
    if (j) {
      owned.add(j.deckId);
      if (j.parentDeckId) owned.add(j.parentDeckId);
    }
    if (e.source === "jiten" && e.sourceId && /^\d+$/.test(e.sourceId)) owned.add(Number(e.sourceId));
    else if (e.source !== "manual" && e.sourceId) pairs.push(sql`(${e.source}, ${e.sourceId})`);
  }
  if (pairs.length) {
    const linked = await database
      .select({ deckId: jitenDeckLinks.deckId })
      .from(jitenDeckLinks)
      .where(sql`(${jitenDeckLinks.source}, ${jitenDeckLinks.sourceId}) in (${sql.join(pairs, sql`, `)})`);
    for (const l of linked) owned.add(l.deckId);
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

  // Anchor: the latest finished title whose series is in the mirror.
  const finished = entries
    .filter((e) => e.status === "finished" && jitenOfMetadata(e.metadata))
    .sort((a, b) => (b.finishedAt ?? b.updatedAt.toISOString()).localeCompare(a.finishedAt ?? a.updatedAt.toISOString()));
  let anchor: LearnerProfile["anchor"] = null;
  for (const e of finished.slice(0, 5)) {
    const j = jitenOfMetadata(e.metadata)!;
    const [row] = await database.select(deckColumns).from(jitenDecks).where(eq(jitenDecks.deckId, j.parentDeckId ?? j.deckId)).limit(1);
    if (row?.difficultyRaw != null) {
      anchor = { title: e.title, row: row as DeckRow };
      break;
    }
  }

  return { owned, level, levelBasis: basis.length, jitenTypes, anchor };
}

function jitenOfMetadata(metadata: Record<string, unknown> | null): JitenStats | null {
  const j = metadata?.jiten;
  return j && typeof j === "object" && typeof (j as JitenStats).deckId === "number" ? (j as JitenStats) : null;
}

// --- Discover shelves --------------------------------------------------------------------

const SHELF = 20;

/** Anime with low Jiten difficulty and slower-than-usual speech, best rated first. */
export async function goodFirstAnime(owned = new Set<number>(), database: Db = defaultDb): Promise<LearnerPick[]> {
  const rows = await database
    .select(deckColumns)
    .from(jitenDecks)
    .where(
      and(
        pickable(),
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
 * Novels, web novels and visual novels between 5,000 and 50,000 characters. Only ones with
 * an AniList or VNDB entry, and ratings under 99: a perfect score there means a handful of
 * votes, which is how obscure titles otherwise top the list.
 */
export async function shortReads(owned = new Set<number>(), database: Db = defaultDb): Promise<LearnerPick[]> {
  const rows = await database
    .select(deckColumns)
    .from(jitenDecks)
    .where(
      and(
        pickable(),
        inArray(jitenDecks.mediaType, [4, 7, 8]),
        between(jitenDecks.characterCount, 5_000, 50_000),
        between(jitenDecks.externalRating, 60, 98),
        sql`exists (select 1 from ${jitenDeckLinks} where ${jitenDeckLinks.deckId} = ${jitenDecks.deckId} and ${jitenDeckLinks.source} in ('anilist', 'vndb'))`,
        notIn(owned),
      ),
    )
    .orderBy(desc(jitenDecks.externalRating))
    .limit(SHELF * 2);
  return (await withoutAdultVns(await toPicks(database, rows as DeckRow[]))).slice(0, SHELF);
}

/** Same type as the anchor, within a quarter point of its difficulty, most alike first. */
export async function similarDifficulty(anchor: DeckRow, owned = new Set<number>(), database: Db = defaultDb): Promise<LearnerPick[]> {
  const d = anchor.difficultyRaw!;
  const rows = await database
    .select(deckColumns)
    .from(jitenDecks)
    .where(
      and(
        pickable(),
        eq(jitenDecks.mediaType, anchor.mediaType),
        between(jitenDecks.difficultyRaw, d - 0.25, d + 0.25),
        gte(jitenDecks.externalRating, 60),
        unrelatedTo(anchor),
        notIn(owned),
      ),
    )
    .orderBy(desc(jitenDecks.externalRating))
    .limit(150);
  return (await withoutAdultVns(await toPicks(database, rankBySimilarity(anchor, rows as DeckRow[], SHELF * 2)))).slice(0, SHELF);
}

/** Well-rated titles a little above the learner's level, in the types they read and watch. */
export async function challengePicks(profile: LearnerProfile, database: Db = defaultDb): Promise<LearnerPick[]> {
  if (profile.level == null) return [];
  const types = profile.jitenTypes.slice(0, 3);
  const rows = await database
    .select(deckColumns)
    .from(jitenDecks)
    .where(
      and(
        pickable(),
        types.length ? inArray(jitenDecks.mediaType, types) : inArray(jitenDecks.mediaType, [1, 4, 7, 9]),
        between(jitenDecks.difficultyRaw, profile.level + 0.2, profile.level + 0.7),
        gte(jitenDecks.externalRating, 72),
        notIn(profile.owned),
      ),
    )
    .orderBy(desc(jitenDecks.externalRating))
    .limit(SHELF * 2);
  return (await withoutAdultVns(await toPicks(database, rows as DeckRow[]))).slice(0, SHELF);
}

/** Jiten difficulty for VNDB ids ("v11"), for the voiced-VN shelf's tiles. */
export async function difficultyForVndb(ids: string[], database: Db = defaultDb): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (!ids.length) return out;
  const rows = await database
    .select({ sourceId: jitenDeckLinks.sourceId, difficulty: jitenDecks.difficultyRaw })
    .from(jitenDeckLinks)
    .innerJoin(jitenDecks, eq(jitenDecks.deckId, jitenDeckLinks.deckId))
    .where(and(eq(jitenDeckLinks.source, "vndb"), inArray(jitenDeckLinks.sourceId, ids), isNull(jitenDecks.parentDeckId), isNotNull(jitenDecks.difficultyRaw)));
  for (const r of rows) if (r.sourceId && !out.has(r.sourceId)) out.set(r.sourceId, r.difficulty!);
  return out;
}

export interface CommunityFinish {
  mediaItemId: string;
  slug: string | null;
  title: string;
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
}

/** Fewer same-type titles than this and a percentage says more about the sample than the title. */
const MIN_POOL = 50;

export async function getTitleComparison(stats: JitenStats, itemType: MediaType, database: Db = defaultDb): Promise<TitleComparison | null> {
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

  let easier: LearnerPick[] = [];
  if (row && difficulty != null) {
    const rows = await database
      .select(deckColumns)
      .from(jitenDecks)
      .where(
        and(
          pickable(),
          eq(jitenDecks.mediaType, jitenType),
          between(jitenDecks.difficultyRaw, difficulty - 1.2, difficulty - 0.3),
          gte(jitenDecks.externalRating, 60),
          unrelatedTo(row as DeckRow),
        ),
      )
      .orderBy(desc(jitenDecks.externalRating))
      .limit(150);
    easier = (await withoutAdultVns(await toPicks(database, rankBySimilarity(row as DeckRow, rows as DeckRow[], 16)))).slice(0, 8);
  }

  return { jitenType, typePlural: JITEN_TYPE_PLURAL[jitenType] ?? "titles", easierThan, slowerThan, easier };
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
