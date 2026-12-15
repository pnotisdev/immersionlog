import "server-only";
import { cache } from "react";
import { and, desc, eq, gte, lt, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  activeTimers,
  goals,
  immersionSessions,
  libraryEntries,
  mediaItems,
  type EntryStatus,
  type MediaType,
  type Unit,
} from "@/db/schema";
import { dayEnd, dayKey, dayStart, eachDayKey } from "./dates";
import { parseTitleParam } from "./title-path";

// --- Timer ---

export const getActiveTimer = cache(async (userId: string) => {
  return db.query.activeTimers.findFirst({
    where: eq(activeTimers.userId, userId),
    with: { mediaItem: true },
  });
});

// --- Sessions ---

export type SessionWithItem = Awaited<ReturnType<typeof getSessionsInRange>>[number];

export async function getSessionsInRange(userId: string, from: Date, to: Date, limit?: number) {
  return db.query.immersionSessions.findMany({
    where: and(
      eq(immersionSessions.userId, userId),
      gte(immersionSessions.startedAt, from),
      lt(immersionSessions.startedAt, to),
    ),
    with: { mediaItem: true },
    orderBy: [desc(immersionSessions.startedAt)],
    limit,
  });
}

export async function getRecentSessions(userId: string, limit = 10) {
  return db.query.immersionSessions.findMany({
    where: eq(immersionSessions.userId, userId),
    with: { mediaItem: true },
    orderBy: [desc(immersionSessions.startedAt)],
    limit,
  });
}

export async function getSessionById(userId: string, id: string) {
  return db.query.immersionSessions.findFirst({
    where: and(eq(immersionSessions.id, id), eq(immersionSessions.userId, userId)),
    with: { mediaItem: true },
  });
}

const sumSeconds = sql<number>`coalesce(sum(${immersionSessions.durationSeconds}), 0)::int`.mapWith(Number);
const countRows = sql<number>`count(*)::int`.mapWith(Number);

export async function sumDuration(userId: string, from: Date, to: Date, mediaType?: MediaType | null) {
  const [row] = await db
    .select({ seconds: sumSeconds })
    .from(immersionSessions)
    .where(
      and(
        eq(immersionSessions.userId, userId),
        gte(immersionSessions.startedAt, from),
        lt(immersionSessions.startedAt, to),
        mediaType ? eq(immersionSessions.mediaType, mediaType) : undefined,
      ),
    );
  return row?.seconds ?? 0;
}

/** Seconds per day ("YYYY-MM-DD" in the user's tz) within [from, to). Days with no sessions are absent. */
export async function getDailyTotals(userId: string, from: Date, to: Date, tz: string) {
  // Group by the output alias: binding tz as a parameter twice makes Postgres treat the
  // SELECT and GROUP BY expressions as different ($1 vs $5).
  const day = sql<string>`to_char(${immersionSessions.startedAt} at time zone ${tz}, 'YYYY-MM-DD')`.as("day");
  const rows = await db
    .select({ day, seconds: sumSeconds, count: countRows })
    .from(immersionSessions)
    .where(
      and(
        eq(immersionSessions.userId, userId),
        gte(immersionSessions.startedAt, from),
        lt(immersionSessions.startedAt, to),
      ),
    )
    .groupBy(sql`"day"`)
    .orderBy(sql`"day"`);
  return new Map(rows.map((r) => [r.day, { seconds: r.seconds, count: r.count }]));
}

/** Every day in [from, to) as a Heatmap-ready row, zero-filled where `daily` has no entry.
 * Shared by the dashboard, profile and Immersion Report — each still decides for itself
 * whether to trim a sparse range down (see their own "short range" logic). */
export function buildHeatmapDays(daily: Map<string, { seconds: number; count: number }>, from: Date, to: Date, tz: string) {
  return eachDayKey(from, to, tz).map((key) => ({
    key,
    seconds: daily.get(key)?.seconds ?? 0,
    sessions: daily.get(key)?.count ?? 0,
  }));
}

function nextDayKey(key: string): string {
  const d = new Date(`${key}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/**
 * Per-request memoized all-time daily totals up to (excluding) `toDayKey` in `tz`.
 * Shared between getProgression, getHeatmapActivity, and the dashboard so a page load
 * never runs multiple full-history daily aggregations.
 */
export const getAllTimeDailyTotals = cache(async (userId: string, tz: string, toDayKey: string) => {
  return getDailyTotals(userId, new Date(0), dayStart(toDayKey, tz), tz);
});

/**
 * Every active day a user has, in their timezone, as compact `[key, seconds, sessions]`
 * tuples for the client-side ActivityHeatmap, which slices whatever span the viewer picks
 * (3 months … all time) out of it without another round trip. One row per *active* day,
 * so even years of history stay a small payload.
 */
export async function getHeatmapActivity(userId: string, tz: string, now = new Date()): Promise<HeatmapActivity> {
  const today = dayKey(now, tz);
  const daily = await getAllTimeDailyTotals(userId, tz, nextDayKey(today));
  return {
    today,
    days: [...daily.entries()].map(([key, d]) => [key, d.seconds, d.count] as [string, number, number]),
  };
}

export interface HeatmapActivity {
  /** "YYYY-MM-DD" in the user's timezone — the grid ends here. */
  today: string;
  /** Active days only, oldest first. */
  days: [key: string, seconds: number, sessions: number][];
}

export async function getTypeBreakdown(userId: string, from: Date, to: Date) {
  return db
    .select({
      mediaType: immersionSessions.mediaType,
      seconds: sumSeconds,
      count: countRows,
    })
    .from(immersionSessions)
    .where(
      and(
        eq(immersionSessions.userId, userId),
        gte(immersionSessions.startedAt, from),
        lt(immersionSessions.startedAt, to),
      ),
    )
    .groupBy(immersionSessions.mediaType)
    .orderBy(desc(sumSeconds));
}

export async function getTopItems(userId: string, from: Date, to: Date, limit = 8) {
  return db
    .select({
      mediaItemId: mediaItems.id,
      slug: mediaItems.slug,
      title: mediaItems.title,
      titleNative: mediaItems.titleNative,
      coverUrl: mediaItems.coverUrl,
      bannerUrl: mediaItems.bannerUrl,
      type: mediaItems.type,
      seconds: sumSeconds,
      count: countRows,
    })
    .from(immersionSessions)
    .innerJoin(mediaItems, eq(immersionSessions.mediaItemId, mediaItems.id))
    .where(
      and(
        eq(immersionSessions.userId, userId),
        gte(immersionSessions.startedAt, from),
        lt(immersionSessions.startedAt, to),
      ),
    )
    .groupBy(mediaItems.id)
    .orderBy(desc(sumSeconds))
    .limit(limit);
}

export async function getLifetimeStats(userId: string) {
  const [row] = await db
    .select({
      seconds: sumSeconds,
      count: countRows,
      firstSession: sql<string | null>`min(${immersionSessions.startedAt})`,
    })
    .from(immersionSessions)
    .where(eq(immersionSessions.userId, userId));
  return row ?? { seconds: 0, count: 0, firstSession: null };
}

/**
 * Number of consecutive active days ending today (or yesterday). When `grace` is true,
 * allows at most 1 missed rest day per 7-calendar-day window (2 consecutive missed days
 * still break the streak, and rest days bridge without inflating the day count).
 */
export function computeStreak(dailyTotals: Map<string, { seconds: number }>, todayKey: string, yesterdayKey: string, grace = false) {
  const keys = [...dailyTotals.keys()].filter((k) => dailyTotals.get(k)!.seconds > 0).sort();
  if (keys.length === 0) return 0;
  const earliest = keys[0];
  const set = new Set(keys);
  const twoDaysAgo = shiftDateKey(yesterdayKey, -1);

  const start = set.has(todayKey)
    ? todayKey
    : set.has(yesterdayKey)
      ? yesterdayKey
      : grace && set.has(twoDaysAgo)
        ? twoDaysAgo
        : null;
  if (!start) return 0;

  let cursor = start;
  let streak = 0;
  let idx = 0;
  let consecutiveMisses = 0;
  // If yesterday was missed (started from twoDaysAgo), it sits at idx = -1 in this walk.
  let lastMissIdx = start === twoDaysAgo ? -1 : -100;

  while (cursor >= earliest) {
    if (set.has(cursor)) {
      streak++;
      consecutiveMisses = 0;
    } else {
      if (!grace || consecutiveMisses >= 1 || idx - lastMissIdx < 7) break;
      consecutiveMisses++;
      lastMissIdx = idx;
    }
    idx++;
    cursor = shiftDateKey(cursor, -1);
  }
  return streak;
}

function shiftDateKey(key: string, days: number): string {
  const d = new Date(`${key}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

// --- Library ---

const getAllLibraryEntries = cache(async (userId: string) => {
  return db.query.libraryEntries.findMany({
    where: eq(libraryEntries.userId, userId),
    with: { mediaItem: true },
    orderBy: [desc(libraryEntries.updatedAt)],
  });
});

export async function getLibrary(userId: string, status?: EntryStatus, type?: MediaType) {
  const rows = await getAllLibraryEntries(userId);
  if (!status && !type) return rows;
  return rows.filter((r) => (!status || r.status === status) && (!type || r.mediaItem.type === type));
}

export async function getLibraryEntry(userId: string, mediaItemId: string) {
  return db.query.libraryEntries.findFirst({
    where: and(eq(libraryEntries.userId, userId), eq(libraryEntries.mediaItemId, mediaItemId)),
  });
}

export const getMediaItem = cache(async (id: string) => {
  return db.query.mediaItems.findFirst({ where: eq(mediaItems.id, id) });
});

/** Resolve a /media/[param] route param by slug first, then by UUID (or legacy slug-uuid). */
export const resolveMediaItem = cache(async (param: string) => {
  let decoded: string;
  try {
    decoded = decodeURIComponent(param);
  } catch {
    return null;
  }
  const bySlug = await db.query.mediaItems.findFirst({ where: eq(mediaItems.slug, decoded) });
  if (bySlug) return bySlug;
  const uuid = parseTitleParam(decoded);
  if (!uuid) return null;
  return getMediaItem(uuid);
});

export async function getSessionsForItem(userId: string, mediaItemId: string) {
  return db.query.immersionSessions.findMany({
    where: and(eq(immersionSessions.userId, userId), eq(immersionSessions.mediaItemId, mediaItemId)),
    orderBy: [desc(immersionSessions.startedAt)],
  });
}

/** Active/paused entries, most recently updated first; what the timer offers as quick picks. */
export async function getActiveEntries(userId: string, limit = 12) {
  return db.query.libraryEntries.findMany({
    where: and(eq(libraryEntries.userId, userId), sql`${libraryEntries.status} in ('active', 'paused', 'planning')`),
    with: { mediaItem: true },
    orderBy: [desc(libraryEntries.updatedAt)],
    limit,
  });
}

// --- Goals ---

export type GoalWithProgress = Awaited<ReturnType<typeof getGoalsWithProgress>>[number];

export async function getGoalsWithProgress(userId: string, tz: string) {
  const rows = await db.query.goals.findMany({
    where: eq(goals.userId, userId),
    orderBy: [desc(goals.createdAt)],
  });

  return Promise.all(
    rows.map(async (g) => {
      const from = dayStart(g.startDate, tz);
      const to = dayEnd(g.endDate, tz);
      const typeFilter = g.mediaType ? eq(immersionSessions.mediaType, g.mediaType) : undefined;
      const range = and(
        eq(immersionSessions.userId, userId),
        gte(immersionSessions.startedAt, from),
        lt(immersionSessions.startedAt, to),
        typeFilter,
      );

      let current: number;
      if (g.metric === "time") {
        const [row] = await db.select({ seconds: sumSeconds }).from(immersionSessions).where(range);
        current = (row?.seconds ?? 0) / 3600;
      } else {
        const [row] = await db
          .select({ amount: sql<number>`coalesce(sum(${immersionSessions.amount}), 0)::int`.mapWith(Number) })
          .from(immersionSessions)
          .where(and(range, eq(immersionSessions.amountUnit, g.metric)));
        current = row?.amount ?? 0;
      }

      const now = new Date();
      const totalMs = to.getTime() - from.getTime();
      const elapsedMs = Math.min(Math.max(now.getTime() - from.getTime(), 0), totalMs);
      const daysTotal = Math.max(1, Math.round(totalMs / 86_400_000));
      const daysLeft = Math.max(0, Math.ceil((to.getTime() - now.getTime()) / 86_400_000));
      const remaining = Math.max(0, g.target - current);

      return {
        ...g,
        current,
        percent: Math.min(100, (current / g.target) * 100),
        expectedPercent: (elapsedMs / totalMs) * 100,
        daysTotal,
        daysLeft,
        remaining,
        perDayNeeded: daysLeft > 0 ? remaining / daysLeft : 0,
        isActive: now >= from && now < to,
        isPast: now >= to,
      };
    }),
  );
}

/** Distinct items the user logged most recently — the dashboard's quick-log shortcuts. */
export async function getRecentItems(userId: string, limit = 6) {
  const last = sql<string>`max(${immersionSessions.startedAt})`;
  return db
    .select({
      mediaItemId: mediaItems.id,
      title: mediaItems.title,
      titleNative: mediaItems.titleNative,
      coverUrl: mediaItems.coverUrl,
      type: mediaItems.type,
      lastAt: last.mapWith((v: string | Date) => new Date(v).toISOString()),
      seconds: sumSeconds,
    })
    .from(immersionSessions)
    .innerJoin(mediaItems, eq(immersionSessions.mediaItemId, mediaItems.id))
    .where(eq(immersionSessions.userId, userId))
    .groupBy(mediaItems.id)
    .orderBy(desc(last))
    .limit(limit);
}

/**
 * Each item's most recently logged session (duration + amount) — seeds "log it again"
 * defaults so a repeat session doesn't need retyping what was typed last time.
 */
export async function getLastSessionByItem(userId: string) {
  const rows = await db
    .selectDistinctOn([immersionSessions.mediaItemId], {
      mediaItemId: immersionSessions.mediaItemId,
      durationSeconds: immersionSessions.durationSeconds,
      amount: immersionSessions.amount,
      amountUnit: immersionSessions.amountUnit,
      startedAt: immersionSessions.startedAt,
    })
    .from(immersionSessions)
    .where(and(eq(immersionSessions.userId, userId), sql`${immersionSessions.mediaItemId} is not null`))
    .orderBy(immersionSessions.mediaItemId, desc(immersionSessions.startedAt));
  return new Map(
    rows.map((r) => [
      r.mediaItemId as string,
      { durationSeconds: r.durationSeconds, amount: r.amount, amountUnit: r.amountUnit as Unit | null, startedAt: r.startedAt },
    ]),
  );
}

/** What the whole community logged the most time on in a range — the Discover rail. */
export async function getCommunityTopItems(from: Date, to: Date, limit = 12) {
  return db
    .select({
      mediaItemId: mediaItems.id,
      slug: mediaItems.slug,
      title: mediaItems.title,
      titleNative: mediaItems.titleNative,
      coverUrl: mediaItems.coverUrl,
      type: mediaItems.type,
      adult: sql<boolean>`coalesce(${mediaItems.metadata}->>'adult' = 'true', false)`,
      seconds: sumSeconds,
      learners: sql<number>`count(distinct ${immersionSessions.userId})::int`.mapWith(Number),
    })
    .from(immersionSessions)
    .innerJoin(mediaItems, eq(immersionSessions.mediaItemId, mediaItems.id))
    .where(and(gte(immersionSessions.startedAt, from), lt(immersionSessions.startedAt, to)))
    .groupBy(mediaItems.id)
    .orderBy(desc(sumSeconds))
    .limit(limit);
}
