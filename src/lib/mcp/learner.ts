/**
 * What the MCP server knows about the connected member as a learner: their library joined
 * with the Jiten and VNDB mirrors, a level per medium, reading speed, pace and taste. The
 * arithmetic is in pure functions (levelsOf, tasteOf, estimateTime, rank) so it can be
 * tested without a database.
 *
 * Levels are Jiten difficulty (0–5), like everywhere on Discover. Community votes are
 * reported next to it and never mixed in.
 */
import "server-only";
import { and, eq, inArray, isNotNull, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { type EntryStatus, immersionSessions, jitenDeckLinks, jitenDecks, kanjiProgress, libraryEntries, type MediaType, mediaItems } from "@/db/schema";
import { cacheGet, cacheSet } from "@/lib/cache-store";
import { type CatalogItem, type CatalogViewer, type DeckMedium, MIN_TAG_PERCENTAGE, rowsOf } from "@/lib/discover-catalog";
import { DEFAULT_START } from "@/lib/discover-ladder";
import { jlptBandForDifficulty } from "@/lib/difficulty-elo";
import { JITEN_GENRES } from "@/lib/jiten-genres";
import { getCatalogViewer, type LearnerProfile } from "@/lib/learner-picks";
import { MEDIA_TYPE_META, type MediaGroup } from "@/lib/media";
import type { McpPrincipal } from "@/lib/oauth";
import { jitenTypeFits } from "@/lib/sources/jiten-deck";
import type { JitenStats } from "@/lib/sources/types";
import { getVnRecords } from "@/lib/vndb-catalog";
import { round } from "./shared";

const JITEN_MEDIUM: Record<number, DeckMedium> = {
  1: "anime",
  2: "series",
  3: "movie",
  4: "light_novel",
  5: "book",
  6: "game",
  7: "visual_novel",
  8: "light_novel",
  9: "manga",
  10: "audio",
  11: "youtube",
};
export const mediumOfDeck = (jitenType: number): DeckMedium | null => JITEN_MEDIUM[jitenType] ?? null;

const TYPE_MEDIUM: Partial<Record<MediaType, DeckMedium>> = {
  anime: "anime",
  manga: "manga",
  light_novel: "light_novel",
  visual_novel: "visual_novel",
  movie: "movie",
  series: "series",
  book: "book",
  game: "game",
  podcast: "audio",
  drama_cd: "audio",
  youtube: "youtube",
};
export const mediumOfType = (type: MediaType): DeckMedium | null => TYPE_MEDIUM[type] ?? null;

export const MEDIUM_GROUP: Record<DeckMedium, MediaGroup> = {
  anime: "listening",
  series: "listening",
  movie: "listening",
  audio: "listening",
  youtube: "listening",
  manga: "reading",
  light_novel: "reading",
  visual_novel: "reading",
  book: "reading",
  game: "reading",
};

// --- Library, joined with the mirrors ------------------------------------------------------

export interface LearnerEntry {
  mediaItemId: string;
  slug: string | null;
  title: string;
  titleNative: string | null;
  type: MediaType;
  medium: DeckMedium | null;
  status: EntryStatus;
  rating: number | null;
  progress: number;
  progressUnit: string | null;
  totalAmount: number | null;
  startedAt: string | null;
  finishedAt: string | null;
  updatedAt: Date;
  notes: string | null;
  /** The catalogue key ("deck:123", "vndb:v11") other tools take. */
  key: string | null;
  deckId: number | null;
  difficulty: number | null;
  /** When those difficulty numbers were last taken from Jiten. */
  difficultyAsOf: string | null;
  characters: number | null;
  tags: string[];
  seconds: number;
}

const jitenOf = (md: Record<string, unknown> | null): JitenStats | null => {
  const j = md?.jiten as JitenStats | undefined;
  return j && typeof j === "object" && typeof j.deckId === "number" ? j : null;
};

/** A deck's tags and genres by name: the strong ones only, each once. */
export function deckTags(row: { tags: { name: string; percentage: number }[] | null; genres: number[] | null }): string[] {
  const names = [
    ...(row.genres ?? []).map((g) => JITEN_GENRES[g]).filter((g) => g && g !== "Adult Only"),
    ...(row.tags ?? []).filter((t) => t.percentage >= MIN_TAG_PERCENTAGE).sort((a, b) => b.percentage - a.percentage).map((t) => t.name),
  ];
  return [...new Map(names.map((n) => [n.toLowerCase(), n])).values()];
}

async function loadEntries(userId: string): Promise<LearnerEntry[]> {
  const [rows, time] = await Promise.all([
    db.select({ entry: libraryEntries, item: mediaItems }).from(libraryEntries).innerJoin(mediaItems, eq(mediaItems.id, libraryEntries.mediaItemId)).where(eq(libraryEntries.userId, userId)),
    db
      .select({ id: immersionSessions.mediaItemId, seconds: sql<number>`sum(${immersionSessions.durationSeconds})`.mapWith(Number) })
      .from(immersionSessions)
      .where(and(eq(immersionSessions.userId, userId), isNotNull(immersionSessions.mediaItemId)))
      .groupBy(immersionSessions.mediaItemId),
  ]);
  const seconds = new Map(time.map((t) => [t.id, t.seconds]));

  const pairs: SQL[] = rows.flatMap(({ item }) => (item.sourceId && item.source !== "manual" && item.source !== "jiten" && !jitenOf(item.metadata) ? [sql`(${item.source}, ${item.sourceId})`] : []));
  const links = pairs.length
    ? await db
        .select({ deckId: jitenDeckLinks.deckId, source: jitenDeckLinks.source, sourceId: jitenDeckLinks.sourceId, type: jitenDecks.mediaType })
        .from(jitenDeckLinks)
        .innerJoin(jitenDecks, eq(jitenDecks.deckId, jitenDeckLinks.deckId))
        .where(sql`(${jitenDeckLinks.source}, ${jitenDeckLinks.sourceId}) in (${sql.join(pairs, sql`, `)})`)
    : [];
  const linked = (item: typeof mediaItems.$inferSelect): number | null => {
    const j = jitenOf(item.metadata);
    if (j) return j.deckId;
    if (item.source === "jiten" && item.sourceId && /^\d{1,9}$/.test(item.sourceId)) return Number(item.sourceId);
    return links.find((l) => l.source === item.source && l.sourceId === item.sourceId && jitenTypeFits(l.type, item.type))?.deckId ?? null;
  };

  const own = new Map(rows.map(({ item }) => [item.id, linked(item)]));
  const columns = {
    deckId: jitenDecks.deckId,
    parentDeckId: jitenDecks.parentDeckId,
    mediaType: jitenDecks.mediaType,
    difficultyRaw: jitenDecks.difficultyRaw,
    characterCount: jitenDecks.characterCount,
    tags: jitenDecks.tags,
    genres: jitenDecks.genres,
  };
  const fetch = async (ids: number[]) => (ids.length ? await db.select(columns).from(jitenDecks).where(inArray(jitenDecks.deckId, ids)) : []);
  const decks = new Map((await fetch([...new Set([...own.values()].filter((d): d is number => d != null))])).map((d) => [d.deckId, d]));
  const parents = [...new Set([...decks.values()].map((d) => d.parentDeckId).filter((d): d is number => d != null && !decks.has(d)))];
  for (const d of await fetch(parents)) decks.set(d.deckId, d);
  const vns = await getVnRecords(rows.filter((r) => r.item.source === "vndb" && r.item.sourceId && own.get(r.item.id) == null).map((r) => r.item.sourceId!));

  return rows.map(({ entry, item }): LearnerEntry => {
    const j = jitenOf(item.metadata);
    const deck = own.get(item.id) != null ? decks.get(own.get(item.id)!) : undefined;
    // Catalogue pages are per series, so a volume or an episode stands for its series there.
    const series = deck?.parentDeckId != null ? (decks.get(deck.parentDeckId) ?? deck) : deck;
    const vn = item.source === "vndb" && item.sourceId ? vns.get(item.sourceId) : undefined;
    return {
      mediaItemId: item.id,
      slug: item.slug,
      title: item.title,
      titleNative: item.titleNative,
      type: item.type,
      medium: mediumOfType(item.type),
      status: entry.status,
      rating: entry.rating,
      progress: entry.progress,
      progressUnit: entry.progressUnit,
      totalAmount: item.totalAmount,
      startedAt: entry.startedAt,
      finishedAt: entry.finishedAt,
      updatedAt: entry.updatedAt,
      notes: entry.notes,
      key: series ? `deck:${series.deckId}` : item.source === "vndb" && item.sourceId ? `vndb:${item.sourceId}` : null,
      deckId: series?.deckId ?? null,
      difficulty: j?.difficulty ?? deck?.difficultyRaw ?? series?.difficultyRaw ?? null,
      difficultyAsOf: j?.difficulty != null ? (j.fetchedAt ?? null) : null,
      characters: j?.characterCount ?? deck?.characterCount ?? null,
      tags: series ? deckTags(series) : (vn?.tags ?? []).filter((t) => t.category === "cont" && t.spoiler === 0).slice(0, 15).map((t) => t.name),
      seconds: seconds.get(item.id) ?? 0,
    };
  });
}

// --- Level -------------------------------------------------------------------------------

export interface MediumLevel {
  /** Median difficulty of what they finished: what they're at home with. */
  level: number;
  /** 80th percentile: the hard end of what they get through. */
  upper: number;
  titles: number;
  confidence: "rough" | "fair" | "good";
  basis: "finished" | "finished and in progress";
  hardest: { title: string; difficulty: number };
}

const quantile = (sorted: number[], q: number) => {
  const at = (sorted.length - 1) * q;
  const lo = Math.floor(at);
  return sorted[lo] + (sorted[Math.min(lo + 1, sorted.length - 1)] - sorted[lo]) * (at - lo);
};

type Scored = Pick<LearnerEntry, "status" | "difficulty" | "title" | "medium">;

/** Null with fewer than three scored titles: one or two say nothing about a level. */
export function levelOf(entries: Scored[]): MediumLevel | null {
  const scored = (statuses: EntryStatus[]) => entries.filter((e) => e.difficulty != null && statuses.includes(e.status));
  let basis: MediumLevel["basis"] = "finished";
  let used = scored(["finished"]);
  if (used.length < 3) {
    basis = "finished and in progress";
    used = scored(["finished", "active"]);
  }
  if (used.length < 3) return null;
  const sorted = used.map((e) => e.difficulty!).sort((a, b) => a - b);
  const hardest = used.reduce((a, b) => (b.difficulty! > a.difficulty! ? b : a));
  return {
    level: round(quantile(sorted, 0.5)),
    upper: round(quantile(sorted, 0.8)),
    titles: used.length,
    confidence: used.length >= 12 ? "good" : used.length >= 6 ? "fair" : "rough",
    basis,
    hardest: { title: hardest.title, difficulty: round(hardest.difficulty!) },
  };
}

export function levelsOf(entries: Scored[]): { overall: MediumLevel | null; byMedium: Partial<Record<DeckMedium, MediumLevel>> } {
  const byMedium: Partial<Record<DeckMedium, MediumLevel>> = {};
  for (const medium of new Set(entries.map((e) => e.medium))) {
    const level = medium && levelOf(entries.filter((e) => e.medium === medium));
    if (level) byMedium[medium] = level;
  }
  return { overall: levelOf(entries), byMedium };
}

export const JLPT_LEVELS = ["N5", "N4", "N3", "N2", "N1"] as const;
/** The middle of each band in jlptBandForDifficulty, for learners who only know their JLPT level. */
export const JLPT_DIFFICULTY: Record<(typeof JLPT_LEVELS)[number], number> = { N5: 0.9, N4: 1.5, N3: 2.2, N2: 2.9, N1: 3.6 };

export interface UsedLevel {
  value: number;
  source: "told by the user" | "this medium" | "all media" | "unknown, assuming a beginner";
}

/** The level to pick for: what the caller said, else this medium's own, else overall, else a beginner's. */
export function levelFor(medium: DeckMedium, levels: ReturnType<typeof levelsOf>, told?: number | null): UsedLevel {
  if (told != null) return { value: told, source: "told by the user" };
  const own = levels.byMedium[medium];
  if (own) return { value: own.level, source: "this medium" };
  if (levels.overall) return { value: levels.overall.level, source: "all media" };
  return { value: DEFAULT_START, source: "unknown, assuming a beginner" };
}

export function fitLabel(difficulty: number, level: number): string {
  const d = difficulty - level;
  return d < -0.6 ? "easy" : d < -0.2 ? "comfortable" : d <= 0.3 ? "at level" : d <= 1 ? "a stretch" : "hard";
}

/**
 * A difficulty for the tools to show: Jiten.moe's estimate, never mixed with members' votes, with
 * the day its numbers were taken so two readings of the same title can be told apart.
 */
export const describeDifficulty = (difficulty: number | null, level: UsedLevel | null, asOf?: string | Date | null) =>
  difficulty == null
    ? null
    : {
        score: round(difficulty),
        source: "Jiten.moe estimate",
        ...(asOf ? { as_of: (typeof asOf === "string" ? asOf : asOf.toISOString()).slice(0, 10) } : {}),
        jlpt_rough: jlptBandForDifficulty(difficulty).jlpt,
        ...(level && level.source !== "unknown, assuming a beginner" ? { vs_user_level: `${difficulty >= level.value ? "+" : ""}${round(difficulty - level.value)}`, fit: fitLabel(difficulty, level.value) } : {}),
      };

// --- Speed and pace ------------------------------------------------------------------------

export interface Speed {
  /** Characters per hour by medium, from sessions that logged characters. */
  byMedium: Partial<Record<DeckMedium, number>>;
  overall: number | null;
}
/** Less logged reading than this and the speed is noise. */
const MIN_SPEED_SECONDS = 3600;
const ASSUMED_SPEED = 7_000;

async function loadSpeed(userId: string): Promise<Speed> {
  const rows = await db
    .select({
      type: immersionSessions.mediaType,
      characters: sql<number>`sum(${immersionSessions.amount})`.mapWith(Number),
      seconds: sql<number>`sum(${immersionSessions.durationSeconds})`.mapWith(Number),
    })
    .from(immersionSessions)
    // The last year only: reading speed grows, and the first books drag it down for ever.
    .where(and(eq(immersionSessions.userId, userId), eq(immersionSessions.amountUnit, "characters"), sql`${immersionSessions.amount} > 0`, sql`${immersionSessions.startedAt} > now() - interval '365 days'`))
    .groupBy(immersionSessions.mediaType);
  const byMedium: Speed["byMedium"] = {};
  let characters = 0;
  let seconds = 0;
  for (const r of rows) {
    if (MEDIA_TYPE_META[r.type].group === "listening") continue;
    characters += r.characters;
    seconds += r.seconds;
    const medium = mediumOfType(r.type);
    if (medium && r.seconds >= MIN_SPEED_SECONDS) byMedium[medium] = Math.round(r.characters / (r.seconds / 3600));
  }
  return { byMedium, overall: seconds >= MIN_SPEED_SECONDS ? Math.round(characters / (seconds / 3600)) : null };
}

const EPISODE_MINUTES: Partial<Record<DeckMedium, number>> = { anime: 24, series: 45 };
/** Subtitle characters per minute of an ordinary show, for films and shows of a few minutes an episode. */
const DIALOGUE_PER_MINUTE = 130;

export interface TimeEstimate {
  hours: number;
  basis: string;
}

export function estimateTime(item: Pick<CatalogItem, "characterCount" | "episodes" | "vnLengthMinutes">, medium: DeckMedium, speed: Speed): TimeEstimate | null {
  const h = (n: number) => round(Math.max(0.1, n), 1);
  if (MEDIUM_GROUP[medium] === "listening") {
    const full = EPISODE_MINUTES[medium];
    const spoken = item.characterCount ? item.characterCount / DIALOGUE_PER_MINUTE : null;
    if (full && item.episodes) {
      // Chiikawa's episodes run two minutes, not 24.
      const minutes = spoken != null && spoken / item.episodes < full / 2 ? Math.max(1, Math.round(spoken / item.episodes)) : full;
      return { hours: h((item.episodes * minutes) / 60), basis: `${item.episodes} episodes at about ${minutes} minutes` };
    }
    if (medium === "movie") return { hours: 2, basis: "a typical film" };
    return full && spoken ? { hours: h(Math.min(3, spoken / 60)), basis: "rough, from the amount of dialogue" } : null;
  }
  const own = speed.byMedium[medium] ?? speed.overall;
  if (item.characterCount && own) return { hours: h(item.characterCount / own), basis: `the user's own ${own} characters/hour` };
  if (item.vnLengthMinutes) return { hours: h(item.vnLengthMinutes / 60), basis: "VNDB's average, mostly fluent readers; a learner takes longer" };
  return item.characterCount ? { hours: h(item.characterCount / ASSUMED_SPEED), basis: `assuming ${ASSUMED_SPEED} characters/hour; the user has no reading speed logged` } : null;
}

// --- Taste ---------------------------------------------------------------------------------

export interface TagStats {
  /** Top-level titles counted. */
  total: number;
  counts: Partial<Record<DeckMedium, Record<string, number>>>;
}

const DAY_MS = 24 * 60 * 60 * 1000;
let tagMemo: { at: number; stats: TagStats } | null = null;
/** For tests. */
export const resetTagMemo = () => void (tagMemo = null);

/** How many titles carry each tag, per medium: what can be searched for, and how telling a tag is. Recounted daily. */
export async function getTagStats(): Promise<TagStats> {
  if (tagMemo && Date.now() - tagMemo.at < DAY_MS) return tagMemo.stats;
  const key = "mcp-tag-stats:v1";
  let stats = await cacheGet<TagStats>(key, DAY_MS).catch(() => undefined);
  if (!stats) {
    const arr = (c: SQL) => sql`(case when jsonb_typeof(${c}) = 'array' then ${c} else '[]'::jsonb end)`;
    const [tags, genres, vnTags, total] = await Promise.all([
      db.execute(sql`select d.media_type as type, t->>'name' as name, count(*)::int as n from jiten_decks d, jsonb_array_elements(${arr(sql`d.tags`)}) t
        where d.parent_deck_id is null and (t->>'percentage')::real >= ${MIN_TAG_PERCENTAGE} group by 1, 2`),
      db.execute(sql`select d.media_type as type, g as genre, count(*)::int as n from jiten_decks d, jsonb_array_elements_text(${arr(sql`d.genres`)}) g
        where d.parent_deck_id is null group by 1, 2`),
      db.execute(sql`select t->>'name' as name, count(*)::int as n from vndb_vns v, jsonb_array_elements(${arr(sql`v.tags`)}) t
        where v.olang = 'ja' and (t->>'spoiler')::int = 0 and t->>'category' <> 'ero' group by 1`),
      db.execute(sql`select count(*)::int as n from jiten_decks where parent_deck_id is null`),
    ]);
    const counts: Record<string, Record<string, number>> = {};
    const add = (medium: DeckMedium | null, name: string | undefined, n: number, merge: "sum" | "max") => {
      if (!medium || !name || name === "Adult Only") return;
      const of = (counts[medium] ??= {});
      of[name] = merge === "sum" ? (of[name] ?? 0) + n : Math.max(of[name] ?? 0, n);
    };
    for (const r of rowsOf<{ type: number; name: string; n: number }>(tags)) add(mediumOfDeck(Number(r.type)), r.name, Number(r.n), "sum");
    // A genre and a tag can share a name ("Romance"): the larger count, not both.
    const byGenre = new Map<string, number>();
    for (const r of rowsOf<{ type: number; genre: string; n: number }>(genres)) {
      const k = `${mediumOfDeck(Number(r.type))}|${JITEN_GENRES[Number(r.genre)]}`;
      byGenre.set(k, (byGenre.get(k) ?? 0) + Number(r.n));
    }
    for (const [k, n] of byGenre) add(k.split("|")[0] as DeckMedium, k.slice(k.indexOf("|") + 1), n, "max");
    for (const r of rowsOf<{ name: string; n: number }>(vnTags)) add("visual_novel", r.name, Number(r.n), "max");
    stats = { total: Number(rowsOf<{ n: number }>(total)[0]?.n ?? 0), counts };
    await cacheSet(key, stats).catch((err) => console.error("[mcp] failed to cache tag stats:", err));
  }
  tagMemo = { at: Date.now(), stats };
  return stats;
}

/** Rare tags say more about taste than "Male Protagonist". 0.15 (everywhere) to 1. */
function telling(stats: TagStats): (tag: string) => number {
  const sums = new Map<string, number>();
  for (const of of Object.values(stats.counts)) for (const [name, n] of Object.entries(of ?? {})) sums.set(name.toLowerCase(), (sums.get(name.toLowerCase()) ?? 0) + n);
  const top = Math.log(stats.total + 2);
  return (tag) => Math.min(1, Math.max(0.15, (top - Math.log((sums.get(tag.toLowerCase()) ?? 1) + 1)) / top));
}

export interface Taste {
  /** By lower-cased tag. */
  weights: Map<string, { name: string; weight: number; titles: number }>;
  /** Titles they liked, most first, for "because you liked…". */
  liked: { title: string; rating: number | null; tags: string[]; liking: number }[];
  telling: (tag: string) => number;
}

const UNRATED: Record<EntryStatus, number> = { finished: 0.5, active: 0.5, paused: 0, planning: 0.15, dropped: -0.7 };

export function tasteOf(entries: Pick<LearnerEntry, "title" | "status" | "rating" | "tags" | "seconds">[], stats: TagStats): Taste {
  const rated = entries.map((e) => e.rating).filter((r): r is number => r != null);
  const mean = rated.length ? rated.reduce((a, b) => a + b, 0) / rated.length : 7;
  const likes = entries.map((e) => {
    // Ratings count against the user's own average, so someone who rates everything 8 still has favourites.
    const base = e.rating != null ? Math.max(-1.5, Math.min(1.5, (e.rating - mean) / 2)) + (e.rating >= 8 ? 0.7 : e.rating >= 6 ? 0.35 : -0.2) : UNRATED[e.status];
    return { e, liking: base > 0 ? base * (1 + Math.min(0.5, e.seconds / 3600 / 80)) : base };
  });
  const weigh = telling(stats);
  const sums = new Map<string, { name: string; sum: number; titles: number }>();
  for (const { e, liking } of likes) {
    for (const t of e.tags) {
      const s = sums.get(t.toLowerCase()) ?? { name: t, sum: 0, titles: 0 };
      sums.set(t.toLowerCase(), { name: s.name, sum: s.sum + liking, titles: s.titles + 1 });
    }
  }
  return {
    weights: new Map([...sums].map(([k, s]) => [k, { name: s.name, weight: (s.sum / Math.sqrt(s.titles + 2)) * weigh(k), titles: s.titles }])),
    liked: likes
      .filter((l) => l.liking >= 0.5 && l.e.tags.length && l.e.status !== "planning")
      .sort((a, b) => b.liking - a.liking)
      .slice(0, 40)
      .map(({ e, liking }) => ({ title: e.title, rating: e.rating, tags: e.tags, liking })),
    telling: weigh,
  };
}

// --- Ranking -------------------------------------------------------------------------------

export interface RankedPick {
  item: CatalogItem;
  medium: DeckMedium;
  level: UsedLevel;
  score: number;
  /** The liked title it has most in common with, and what they share. */
  because: { title: string; rating: number | null; shared: string[] } | null;
}

export interface Candidate {
  item: CatalogItem;
  medium: DeckMedium;
  level: UsedLevel;
  /** Difficulty to aim at: the level moved by the mode. */
  target: number;
}

const itemTags = (item: CatalogItem) => [...new Map([...item.genres, ...item.tags].filter((t) => t !== "Adult Only").map((t) => [t.toLowerCase(), t])).values()];

/**
 * Best first: how close the difficulty is to the target, how much the tags match what the
 * user rates and finishes, then the source site's rating. With several media the picks are
 * dealt in turn, so one medium's higher ratings can't crowd out the others.
 */
export function rank(candidates: Candidate[], taste: Taste, limit: number): RankedPick[] {
  const raw = candidates.map((c) => {
    const tags = itemTags(c.item);
    const sum = tags.reduce((n, t) => n + (taste.weights.get(t.toLowerCase())?.weight ?? 0), 0);
    return { c, tags, taste: sum / Math.sqrt(tags.length + 3) };
  });
  const top = Math.max(0.001, ...raw.map((r) => r.taste));
  const scored = raw
    .map(({ c, tags, taste: t }): RankedPick => {
      const fit = c.item.difficulty == null ? 0.3 : Math.max(0, 1 - Math.abs(c.item.difficulty - c.target));
      // Jiten's 99–100s are a handful of votes.
      const rating = c.item.rating == null || c.item.rating >= 99 ? 0.6 : c.item.rating / 100;
      const set = new Set(tags.map((x) => x.toLowerCase()));
      const best = taste.liked
        .map((l) => {
          const shared = l.tags.filter((x) => set.has(x.toLowerCase())).sort((a, b) => taste.telling(b) - taste.telling(a));
          return { l, shared, strength: shared.reduce((n, x) => n + taste.telling(x), 0) * (0.7 + Math.min(1, l.liking) * 0.3) };
        })
        .sort((a, b) => b.strength - a.strength)[0];
      return {
        item: c.item,
        medium: c.medium,
        level: c.level,
        score: round(fit * 0.35 + Math.max(-1, t / top) * 0.4 + rating * 0.25, 3),
        because: best && best.shared.length >= 2 ? { title: best.l.title, rating: best.l.rating, shared: best.shared.slice(0, 5) } : null,
      };
    })
    .sort((a, b) => b.score - a.score);

  const queues = new Map<DeckMedium, RankedPick[]>();
  for (const s of scored) queues.set(s.medium, [...(queues.get(s.medium) ?? []), s]);
  const out: RankedPick[] = [];
  while (out.length < limit && [...queues.values()].some((q) => q.length)) {
    for (const q of queues.values()) {
      const next = q.shift();
      if (next && out.length < limit) out.push(next);
    }
  }
  return out;
}

// --- All of it -----------------------------------------------------------------------------

export interface McpLearner {
  userId: string;
  viewer: CatalogViewer & { profile: LearnerProfile };
  profile: LearnerProfile;
  entries: LearnerEntry[];
  levels: ReturnType<typeof levelsOf>;
  speed: Speed;
  taste: Taste;
  kanjiStudied: number;
  /** Seconds a day over the last 30 days. */
  dailySeconds: number;
  /** Does the account allow 18+ titles at all? */
  allowsAdult: boolean;
  /** When the catalogue's copy of Jiten was last refreshed: how recent its difficulty numbers are. */
  catalogAsOf: string | null;
}

export async function loadLearner(user: McpPrincipal["user"]): Promise<McpLearner> {
  const [viewer, entries, speed, stats, kanji, recent, mirror] = await Promise.all([
    getCatalogViewer(user),
    loadEntries(user.id),
    loadSpeed(user.id),
    getTagStats(),
    db.$count(kanjiProgress, eq(kanjiProgress.userId, user.id)),
    db
      .select({ seconds: sql<number>`coalesce(sum(${immersionSessions.durationSeconds}), 0)`.mapWith(Number) })
      .from(immersionSessions)
      .where(and(eq(immersionSessions.userId, user.id), sql`${immersionSessions.startedAt} > now() - interval '30 days'`)),
    db.select({ at: sql<string | null>`max(${jitenDecks.syncedAt})::text` }).from(jitenDecks),
  ]);
  return {
    userId: user.id,
    viewer,
    profile: viewer.profile,
    entries,
    levels: levelsOf(entries),
    speed,
    taste: tasteOf(entries, stats),
    kanjiStudied: kanji,
    dailySeconds: (recent[0]?.seconds ?? 0) / 30,
    allowsAdult: viewer.mode !== "safe",
    catalogAsOf: mirror[0]?.at ?? null,
  };
}

/** 18+ titles need both the account setting and this call asking for them. */
export function viewerFor(learner: McpLearner, includeAdult: boolean | undefined): CatalogViewer {
  return { ...learner.viewer, mode: includeAdult && learner.allowsAdult ? learner.viewer.mode : "safe" };
}
