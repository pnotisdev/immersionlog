import "server-only";
import { and, desc, eq, ne, sql } from "drizzle-orm";
import { db } from "@/db";
import { immersionSessions, libraryEntries, type MediaSource, type MediaType, mediaDifficultyVotes, mediaItems, type Unit, user } from "@/db/schema";
import { cacheGet, cacheSet } from "@/lib/cache-store";
import type { JitenStats } from "@/lib/sources/types";
import { voicedVns } from "@/lib/sources/vndb";
import { getVnRecords } from "@/lib/vndb-catalog";
import { mediaPath, parseTitleParam, slugify, titlePath, titleSlug } from "./title-path";
import { publicMember } from "./visibility";
export { classifyLengthBand, extractTitleTags, isVoicedMetadata, type LengthBand, LENGTH_BAND_LABELS } from "./titles-filters";

export { mediaPath, parseTitleParam, slugify, titlePath, titleSlug };

/*
 * Public title pages (/titles/…): what a search engine, or someone opening a shared
 * link, sees for a media item. Only shared external items have one; manual items are
 * their creator's own and never public. Community numbers only count people with a
 * public profile and sessions that aren't hidden, and averages need a minimum number
 * of people behind them so no single person's time can be read off the page.
 */

export const MIN_FOR_AVERAGE = 3;

type Item = typeof mediaItems.$inferSelect;

export async function getPublicTitle(id: string): Promise<Item | null> {
  const item = await db.query.mediaItems.findFirst({ where: and(eq(mediaItems.id, id), ne(mediaItems.source, "manual")) });
  return item ?? null;
}

/** Resolve a /titles/[param] route param by slug first, then by trailing UUID. */
export async function resolvePublicTitle(param: string): Promise<Item | null> {
  let decoded: string;
  try {
    decoded = decodeURIComponent(param);
  } catch {
    return null;
  }
  const bySlug = await db.query.mediaItems.findFirst({ where: and(eq(mediaItems.slug, decoded), ne(mediaItems.source, "manual")) });
  if (bySlug) return bySlug;
  const id = parseTitleParam(decoded);
  if (!id) return null;
  return getPublicTitle(id);
}

export function isAdult(item: Pick<Item, "metadata">): boolean {
  return item.metadata?.adult === true;
}

export function jitenOf(item: Pick<Item, "metadata">): JitenStats | null {
  const j = item.metadata?.jiten;
  return j && typeof j === "object" ? (j as JitenStats) : null;
}

export interface TitleStats {
  /** Public learners who logged time on it. */
  learners: number;
  seconds: number;
  sessions: number;
  /** Public learners who marked it finished. */
  finished: number;
  /** Average logged time of finished public learners; null below MIN_FOR_AVERAGE. */
  avgSecondsToFinish: number | null;
  difficulty: { average: number | null; count: number };
}

const publicSessions = and(eq(immersionSessions.hidden, false), publicMember);

export async function getTitleStats(id: string): Promise<TitleStats> {
  const [[totals], finishedRows, [diff]] = await Promise.all([
    db
      .select({
        learners: sql<number>`count(distinct ${immersionSessions.userId})::int`.mapWith(Number),
        seconds: sql<number>`coalesce(sum(${immersionSessions.durationSeconds}), 0)::int`.mapWith(Number),
        sessions: sql<number>`count(*)::int`.mapWith(Number),
      })
      .from(immersionSessions)
      .innerJoin(user, eq(user.id, immersionSessions.userId))
      .where(and(eq(immersionSessions.mediaItemId, id), publicSessions)),
    // Each finished public learner's total logged time on this title.
    db
      .select({ seconds: sql<number>`coalesce(sum(${immersionSessions.durationSeconds}), 0)::int`.mapWith(Number) })
      .from(libraryEntries)
      .innerJoin(user, eq(user.id, libraryEntries.userId))
      .leftJoin(
        immersionSessions,
        and(
          eq(immersionSessions.userId, libraryEntries.userId),
          eq(immersionSessions.mediaItemId, libraryEntries.mediaItemId),
          eq(immersionSessions.hidden, false),
        ),
      )
      .where(and(eq(libraryEntries.mediaItemId, id), eq(libraryEntries.status, "finished"), publicMember))
      .groupBy(libraryEntries.id),
    db
      .select({
        average: sql<number | null>`avg(${mediaDifficultyVotes.value})`.mapWith((v) => (v == null ? null : Number(v))),
        count: sql<number>`count(*)::int`.mapWith(Number),
      })
      .from(mediaDifficultyVotes)
      .where(eq(mediaDifficultyVotes.mediaItemId, id)),
  ]);

  const withTime = finishedRows.filter((r) => r.seconds > 0);
  return {
    learners: totals?.learners ?? 0,
    seconds: totals?.seconds ?? 0,
    sessions: totals?.sessions ?? 0,
    finished: finishedRows.length,
    avgSecondsToFinish:
      withTime.length >= MIN_FOR_AVERAGE ? Math.round(withTime.reduce((a, r) => a + r.seconds, 0) / withTime.length) : null,
    difficulty: {
      average: diff?.count && diff.count >= MIN_FOR_AVERAGE ? diff.average : null,
      count: diff?.count ?? 0,
    },
  };
}

/**
 * Worth a search result: something beyond what the source site already says. A Jiten
 * character count (reading-time estimates are computed from it), or real activity.
 * Adult items are never indexed.
 */
export function isIndexable(item: Item, stats: Pick<TitleStats, "learners" | "difficulty">): boolean {
  if (isAdult(item)) return false;
  return jitenOf(item)?.characterCount != null || stats.learners >= 1 || stats.difficulty.count >= MIN_FOR_AVERAGE;
}

export interface TitleListing {
  id: string;
  slug: string | null;
  source: MediaSource;
  sourceId: string | null;
  title: string;
  titleNative: string | null;
  type: MediaType;
  coverUrl: string | null;
  year: number | null;
  totalAmount: number | null;
  totalUnit: Unit | null;
  metadata: Record<string, unknown> | null;
  learners: number;
  seconds: number;
  updatedAt: Date;
}

const TITLES_TTL_MS = 5 * 60 * 1000;
const titlesMemo = new Map<string, { at: number; value: Promise<TitleListing[]> }>();

function reviveDates(rows: TitleListing[]): TitleListing[] {
  return rows.map((r) => ({ ...r, updatedAt: new Date(r.updatedAt) }));
}

async function queryPublicTitles(opts: { type?: MediaType; excludeId?: string; limit?: number }): Promise<TitleListing[]> {
  const activity = db
    .select({
      mediaItemId: immersionSessions.mediaItemId,
      learners: sql<number>`count(distinct ${immersionSessions.userId})::int`.as("learners"),
      seconds: sql<number>`sum(${immersionSessions.durationSeconds})::int`.as("seconds"),
      lastAt: sql<Date>`max(${immersionSessions.startedAt})`.as("last_at"),
    })
    .from(immersionSessions)
    .innerJoin(user, eq(user.id, immersionSessions.userId))
    .where(publicSessions)
    .groupBy(immersionSessions.mediaItemId)
    .as("activity");

  const rows = await db
    .select({
      id: mediaItems.id,
      slug: mediaItems.slug,
      source: mediaItems.source,
      sourceId: mediaItems.sourceId,
      title: mediaItems.title,
      titleNative: mediaItems.titleNative,
      type: mediaItems.type,
      coverUrl: mediaItems.coverUrl,
      year: mediaItems.year,
      totalAmount: mediaItems.totalAmount,
      totalUnit: mediaItems.totalUnit,
      metadata: mediaItems.metadata,
      createdAt: mediaItems.createdAt,
      learners: sql<number>`coalesce(${activity.learners}, 0)`.mapWith(Number),
      seconds: sql<number>`coalesce(${activity.seconds}, 0)`.mapWith(Number),
      lastAt: activity.lastAt,
    })
    .from(mediaItems)
    .leftJoin(activity, eq(activity.mediaItemId, mediaItems.id))
    .where(
      and(
        ne(mediaItems.source, "manual"),
        sql`coalesce((${mediaItems.metadata}->>'adult')::boolean, false) = false`,
        sql`(${activity.learners} > 0 or ${mediaItems.metadata}->'jiten'->>'characterCount' is not null)`,
        opts.type ? eq(mediaItems.type, opts.type) : undefined,
        opts.excludeId ? ne(mediaItems.id, opts.excludeId) : undefined,
      ),
    )
    .orderBy(desc(sql`coalesce(${activity.learners}, 0)`), desc(sql`coalesce(${activity.seconds}, 0)`), mediaItems.title)
    .limit(opts.limit ?? 5000);

  return rows.map((r) => ({
    ...r,
    updatedAt: r.lastAt ? new Date(r.lastAt) : r.createdAt,
  }));
}

function loadCachedTitles(cacheKey: string, fetchLimit: number, type?: MediaType): Promise<TitleListing[]> {
  const hit = titlesMemo.get(cacheKey);
  if (hit && Date.now() - hit.at < TITLES_TTL_MS) return hit.value;

  const value = cacheGet<TitleListing[]>(cacheKey, TITLES_TTL_MS)
    .then((shared) => (shared ? reviveDates(shared) : undefined))
    .catch(() => undefined)
    .then((shared) => {
      if (shared) return shared;
      return queryPublicTitles({ type, limit: fetchLimit }).then((fresh) => {
        cacheSet(cacheKey, fresh).catch((err) => console.error("[titles] failed to persist cache:", err));
        return fresh;
      });
    })
    .catch((err) => {
      titlesMemo.delete(cacheKey);
      throw err;
    });

  titlesMemo.set(cacheKey, { at: Date.now(), value });
  return value;
}

/**
 * Titles for the /titles index and the sitemap: shared, non-adult items that are
 * indexable by the rule above (public activity, or Jiten stats). Most-tracked first.
 */
export async function listPublicTitles(opts: { type?: MediaType; excludeId?: string; limit?: number } = {}): Promise<TitleListing[]> {
  // Unfiltered list (/titles and /sitemap.xml): share one 5-minute cached query up to 5000 rows.
  if (!opts.type && !opts.excludeId && (opts.limit ?? 5000) <= 5000) {
    const all = await loadCachedTitles("public-titles:v3:all", 5000);
    return opts.limit ? all.slice(0, opts.limit) : all;
  }
  // Per-type related rails (/titles/[slug]): cache top 20 per type and filter excludeId in JS.
  if (opts.type && (opts.limit ?? 20) <= 19) {
    const byType = await loadCachedTitles(`public-titles:v3:type:${opts.type}`, 20, opts.type);
    const filtered = opts.excludeId ? byType.filter((r) => r.id !== opts.excludeId) : byType;
    return opts.limit ? filtered.slice(0, opts.limit) : filtered;
  }
  // Fallback for large sitemap limits (>5000): still avoid uncached repeat hits in-process.
  if (!opts.type && !opts.excludeId) {
    const key = `public-titles:v3:all:${opts.limit}`;
    const all = await loadCachedTitles(key, opts.limit ?? 45_000);
    return opts.limit ? all.slice(0, opts.limit) : all;
  }
  return queryPublicTitles(opts);
}

const VOICED_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/** Cached batch check for VNDB visual novels with Japanese voice acting. */
export async function getVoicedVndbSet(ids: string[]): Promise<Set<string>> {
  const valid = [...new Set(ids)].filter((id) => /^v\d{1,7}$/.test(id)).sort().slice(0, 100);
  if (!valid.length) return new Set();
  // The mirror answers for everything sync:vndb has seen; only the rest is asked (and cached).
  const mirrored = await getVnRecords(valid).catch(() => new Map());
  const local = [...mirrored.values()].filter((v) => (v.voicedLevel ?? 0) >= 3).map((v) => v.vndbId as string);
  const rest = valid.filter((id) => !mirrored.has(id));
  if (!rest.length) return new Set(local);
  const key = `voiced-vn:v1:${rest.join(",")}`;
  const cached = await cacheGet<string[]>(key, VOICED_TTL_MS).catch(() => undefined);
  if (cached) return new Set([...local, ...cached]);
  const found = await voicedVns(rest).catch(() => new Set<string>());
  if (found.size > 0) {
    cacheSet(key, [...found]).catch(() => undefined);
  }
  return new Set([...local, ...found]);
}
