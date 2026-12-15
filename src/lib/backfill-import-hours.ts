import "server-only";
import { and, eq, isNotNull, ne } from "drizzle-orm";
import type { Db } from "@/db";
import { immersionSessions, libraryEntries, mediaItems, user } from "@/db/schema";
import { estimateImportedDuration, IMPORTED_SESSION_NOTE, resolveImportSessionDate, withoutImportStamp } from "@/lib/import-hours";

const BATCH_SIZE = 500;

export async function backfillUserLibraryHours(
  database: Db,
  userId: string,
  opts: { dryRun?: boolean; now?: Date } = {},
): Promise<{ sessionsLogged: number; secondsLogged: number; titlesChecked: number }> {
  const now = opts.now ?? new Date();
  const [userRow, entries, existingSessions] = await Promise.all([
    database.select({ createdAt: user.createdAt }).from(user).where(eq(user.id, userId)).limit(1),
    database
      .select({
        mediaItemId: libraryEntries.mediaItemId,
        status: libraryEntries.status,
        progress: libraryEntries.progress,
        progressUnit: libraryEntries.progressUnit,
        startedAt: libraryEntries.startedAt,
        finishedAt: libraryEntries.finishedAt,
        createdAt: libraryEntries.createdAt,
        mediaType: mediaItems.type,
        totalAmount: mediaItems.totalAmount,
        totalUnit: mediaItems.totalUnit,
        metadata: mediaItems.metadata,
      })
      .from(libraryEntries)
      .innerJoin(mediaItems, eq(mediaItems.id, libraryEntries.mediaItemId))
      .where(and(eq(libraryEntries.userId, userId), ne(libraryEntries.status, "planning"))),
    database
      .selectDistinct({ mediaItemId: immersionSessions.mediaItemId })
      .from(immersionSessions)
      .where(and(eq(immersionSessions.userId, userId), isNotNull(immersionSessions.mediaItemId))),
  ]);

  const userCreatedAt = userRow[0]?.createdAt ?? now;
  const fallbackAnchor = userCreatedAt.getTime() < now.getTime() ? userCreatedAt : now;
  const loggedMediaIds = new Set(existingSessions.map((s) => s.mediaItemId).filter((id): id is string => Boolean(id)));

  const toInsert: (typeof immersionSessions.$inferInsert)[] = [];
  let secondsLogged = 0;

  for (const e of entries) {
    if (loggedMediaIds.has(e.mediaItemId)) continue;
    const est = estimateImportedDuration({
      mediaType: e.mediaType,
      status: e.status,
      progress: e.progress,
      progressUnit: e.progressUnit,
      totalAmount: e.totalAmount,
      totalUnit: e.totalUnit,
      metadata: e.metadata,
    });
    if (!est) continue;

    loggedMediaIds.add(e.mediaItemId);
    secondsLogged += est.durationSeconds;
    toInsert.push({
      userId,
      mediaItemId: e.mediaItemId,
      mediaType: e.mediaType,
      startedAt: resolveImportSessionDate({
        ...withoutImportStamp(e),
        fallbackAnchor,
        now,
      }),
      durationSeconds: est.durationSeconds,
      amount: est.amount,
      amountUnit: est.amountUnit,
      notes: IMPORTED_SESSION_NOTE,
    });
  }

  if (!opts.dryRun && toInsert.length > 0) {
    for (let i = 0; i < toInsert.length; i += BATCH_SIZE) {
      await database.insert(immersionSessions).values(toInsert.slice(i, i + BATCH_SIZE));
    }
  }

  return {
    sessionsLogged: toInsert.length,
    secondsLogged,
    titlesChecked: entries.length,
  };
}

/**
 * Moves sessions an earlier backfill put on the import day (see withoutImportStamp) to where
 * this one would put them. Only touches estimated sessions still sitting exactly on that
 * date: ones with a real date, or that the member moved, stay. Durations don't change.
 */
export async function redateImportedSessions(
  database: Db,
  userId: string,
  opts: { dryRun?: boolean } = {},
): Promise<{ moved: number; seconds: number; byDay: { from: string; to: string; sessions: number; seconds: number }[] }> {
  const rows = await database
    .select({
      id: immersionSessions.id,
      sessionAt: immersionSessions.startedAt,
      loggedAt: immersionSessions.createdAt,
      durationSeconds: immersionSessions.durationSeconds,
      startedAt: libraryEntries.startedAt,
      finishedAt: libraryEntries.finishedAt,
      createdAt: libraryEntries.createdAt,
      joinedAt: user.createdAt,
    })
    .from(immersionSessions)
    .innerJoin(user, eq(user.id, immersionSessions.userId))
    .innerJoin(libraryEntries, and(eq(libraryEntries.userId, immersionSessions.userId), eq(libraryEntries.mediaItemId, immersionSessions.mediaItemId)))
    .where(and(eq(immersionSessions.userId, userId), eq(immersionSessions.notes, IMPORTED_SESSION_NOTE)));

  const moves = rows.flatMap((r) => {
    const base = { fallbackAnchor: r.joinedAt, now: r.loggedAt };
    const was = resolveImportSessionDate({ startedAt: r.startedAt, finishedAt: r.finishedAt, ...base });
    const to = resolveImportSessionDate({ ...withoutImportStamp(r), ...base });
    return r.sessionAt.getTime() === was.getTime() && was.getTime() !== to.getTime() ? [{ ...r, to }] : [];
  });
  if (!opts.dryRun && moves.length) {
    await database.transaction(async (tx) => {
      for (const m of moves) await tx.update(immersionSessions).set({ startedAt: m.to, updatedAt: new Date() }).where(eq(immersionSessions.id, m.id));
    });
  }

  const byDay = new Map<string, { from: string; to: string; sessions: number; seconds: number }>();
  for (const m of moves) {
    const [from, to] = [m.sessionAt, m.to].map((d) => d.toISOString().slice(0, 10));
    const g = byDay.get(`${from}>${to}`) ?? { from, to, sessions: 0, seconds: 0 };
    byDay.set(`${from}>${to}`, { ...g, sessions: g.sessions + 1, seconds: g.seconds + m.durationSeconds });
  }
  return { moved: moves.length, seconds: moves.reduce((a, m) => a + m.durationSeconds, 0), byDay: [...byDay.values()] };
}
