"use server";

import { and, eq, inArray, isNotNull, or } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/db";
import {
  goals,
  grammarProgress,
  immersionSessions,
  kanjiProgress,
  libraryEntries,
  mediaItems,
} from "@/db/schema";
import { backfillUserLibraryHours } from "@/lib/backfill-import-hours";
import { parseSessionsCsv, type CsvImportFormat } from "@/lib/csv-import";
import { estimateImportedDuration, IMPORTED_SESSION_NOTE, resolveImportSessionDate } from "@/lib/import-hours";
import { parseJsonBackup } from "@/lib/json-backup";
import { MEDIA_TYPE_META } from "@/lib/media";
import { upsertExternalItem } from "@/lib/media-upsert";
import { createRateLimiter } from "@/lib/rate-limit";
import { requireUser } from "@/lib/session";
import {
  fetchAniListUserList,
  fetchBookmeterUserList,
  fetchLearnNativelyList,
  fetchMalUserList,
  fetchVndbUserList,
  parseMalXml,
  resolveMalList,
  type ImportedListEntry,
} from "@/lib/sources/list-import";
import type { ActionResult } from "./types";

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const BATCH_SIZE = 500;
const bulkImportLimiter = createRateLimiter({ limit: 5, windowMs: 60_000 });

async function insertInChunks<T>(rows: T[], insertFn: (chunk: T[]) => Promise<unknown>) {
  for (let i = 0; i < rows.length; i += BATCH_SIZE) {
    await insertFn(rows.slice(i, i + BATCH_SIZE));
  }
}

async function saveImportedList(
  actor: { id: string; username?: string | null; createdAt?: Date },
  entries: ImportedListEntry[],
  logEstimatedTime = true,
): Promise<{ imported: number; skipped: number; sessionsLogged: number; secondsLogged: number }> {
  const userId = actor.id;
  let imported = 0;
  let skipped = 0;
  const savedEntries: {
    entry: ImportedListEntry;
    mediaItemId: string;
    progress: number;
    unit: (typeof libraryEntries.$inferInsert)["progressUnit"];
  }[] = [];

  for (const entry of entries) {
    const { id: mediaItemId } = await upsertExternalItem(db, entry.item, userId);
    const unit = entry.item.totalUnit ?? MEDIA_TYPE_META[entry.item.mediaType].defaultUnit;
    let progress = entry.progress;
    if (entry.status === "finished" && progress === 0 && entry.item.totalAmount) {
      progress = entry.item.totalAmount;
    }
    if (entry.item.totalAmount && progress > entry.item.totalAmount) {
      progress = entry.item.totalAmount;
    }

    const inserted = await db
      .insert(libraryEntries)
      .values({
        userId,
        mediaItemId,
        status: entry.status,
        progress,
        progressUnit: unit,
        rating: entry.rating,
        startedAt: entry.startedAt ?? null,
        finishedAt: entry.finishedAt ?? null,
      })
      .onConflictDoNothing({ target: [libraryEntries.userId, libraryEntries.mediaItemId] })
      .returning({ id: libraryEntries.id });

    if (inserted.length > 0) imported++;
    else skipped++;

    savedEntries.push({ entry, mediaItemId, progress, unit });
  }

  let sessionsLogged = 0;
  let secondsLogged = 0;

  if (logEstimatedTime && savedEntries.length > 0) {
    const now = new Date();
    const fallbackAnchor = actor.createdAt && actor.createdAt.getTime() < now.getTime() ? actor.createdAt : now;
    const touchedIds = [...new Set(savedEntries.map((s) => s.mediaItemId))];

    const existingSessions = await db
      .selectDistinct({ mediaItemId: immersionSessions.mediaItemId })
      .from(immersionSessions)
      .where(and(eq(immersionSessions.userId, userId), isNotNull(immersionSessions.mediaItemId)));
    const loggedMediaIds = new Set(existingSessions.map((s) => s.mediaItemId).filter((id): id is string => Boolean(id)));

    const dbMediaById = new Map<
      string,
      {
        id: string;
        type: typeof mediaItems.$inferSelect.type;
        totalAmount: number | null;
        totalUnit: typeof mediaItems.$inferSelect.totalUnit;
        metadata: Record<string, unknown> | null;
      }
    >();
    for (let i = 0; i < touchedIds.length; i += BATCH_SIZE) {
      const rows = await db
        .select({
          id: mediaItems.id,
          type: mediaItems.type,
          totalAmount: mediaItems.totalAmount,
          totalUnit: mediaItems.totalUnit,
          metadata: mediaItems.metadata,
        })
        .from(mediaItems)
        .where(inArray(mediaItems.id, touchedIds.slice(i, i + BATCH_SIZE)));
      for (const r of rows) dbMediaById.set(r.id, r);
    }

    const sessionsToInsert: (typeof immersionSessions.$inferInsert)[] = [];
    for (const s of savedEntries) {
      if (loggedMediaIds.has(s.mediaItemId)) continue;
      const item = dbMediaById.get(s.mediaItemId);
      if (!item) continue;
      const est = estimateImportedDuration({
        mediaType: item.type,
        status: s.entry.status,
        progress: s.progress,
        progressUnit: s.unit ?? null,
        totalAmount: item.totalAmount,
        totalUnit: item.totalUnit,
        metadata: item.metadata,
        repeat: s.entry.repeat,
      });
      if (!est) continue;

      loggedMediaIds.add(s.mediaItemId);
      secondsLogged += est.durationSeconds;
      sessionsToInsert.push({
        userId,
        mediaItemId: s.mediaItemId,
        mediaType: item.type,
        startedAt: resolveImportSessionDate({
          finishedAt: s.entry.finishedAt,
          startedAt: s.entry.startedAt,
          updatedAt: s.entry.updatedAt,
          fallbackAnchor,
          now,
        }),
        durationSeconds: est.durationSeconds,
        amount: est.amount,
        amountUnit: est.amountUnit,
        notes: IMPORTED_SESSION_NOTE,
      });
    }

    if (sessionsToInsert.length > 0) {
      await insertInChunks(sessionsToInsert, (chunk) => db.insert(immersionSessions).values(chunk));
      sessionsLogged = sessionsToInsert.length;
    }
  }

  revalidatePath("/library");
  revalidatePath("/dashboard");
  revalidatePath("/stats");
  revalidatePath("/log");
  revalidatePath("/ranking");
  if (actor.username) revalidatePath(`/u/${actor.username}`);
  return { imported, skipped, sessionsLogged, secondsLogged };
}

async function runUserListImport(
  input: string,
  emptyError: string,
  label: string,
  fetcher: (clean: string) => Promise<ImportedListEntry[]>,
  logEstimatedTime = true,
): Promise<ActionResult<{ imported: number; skipped: number; sessionsLogged: number; secondsLogged: number }>> {
  const user = await requireUser();
  if (!bulkImportLimiter(user.id).allowed) {
    return { ok: false, error: "Please wait a minute before starting another import." };
  }
  const clean = input.trim().replace(/^@/, "");
  if (!clean) return { ok: false, error: emptyError };

  try {
    const entries = await fetcher(clean);
    if (entries.length === 0) {
      return { ok: false, error: `No public ${label} entries found for "${clean}".` };
    }
    const counts = await saveImportedList(user, entries, logEstimatedTime);
    return { ok: true, data: counts };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : `Could not import from ${label}.` };
  }
}

/** Imports a public AniList user's anime, manga, and light novel lists. */
export async function importAniListAction(
  username: string,
  includePlanning = true,
  logEstimatedTime = true,
): Promise<ActionResult<{ imported: number; skipped: number; sessionsLogged: number; secondsLogged: number }>> {
  return runUserListImport(
    username,
    "Enter your AniList username.",
    "AniList",
    (clean) => fetchAniListUserList(clean, includePlanning),
    logEstimatedTime,
  );
}

/** Imports a public VNDB user's visual novel list. */
export async function importVndbAction(
  usernameOrId: string,
  includePlanning = true,
  logEstimatedTime = true,
): Promise<ActionResult<{ imported: number; skipped: number; sessionsLogged: number; secondsLogged: number }>> {
  return runUserListImport(
    usernameOrId,
    "Enter your VNDB username or u12345 user ID.",
    "VNDB",
    (clean) => fetchVndbUserList(clean, includePlanning),
    logEstimatedTime,
  );
}

/** Imports a public LearnNatively user's Japanese reading list. */
export async function importLearnNativelyAction(
  username: string,
  includePlanning = true,
  logEstimatedTime = true,
): Promise<ActionResult<{ imported: number; skipped: number; sessionsLogged: number; secondsLogged: number }>> {
  return runUserListImport(
    username,
    "Enter your LearnNatively username.",
    "LearnNatively",
    (clean) => fetchLearnNativelyList(clean, includePlanning),
    logEstimatedTime,
  );
}

/** Imports a public Bookmeter (読書メーター) user's shelves. */
export async function importBookmeterAction(
  userIdOrUrl: string,
  includePlanning = true,
  logEstimatedTime = true,
): Promise<ActionResult<{ imported: number; skipped: number; sessionsLogged: number; secondsLogged: number }>> {
  return runUserListImport(
    userIdOrUrl,
    "Enter your numeric Bookmeter user ID or profile URL.",
    "Bookmeter",
    (clean) => fetchBookmeterUserList(clean, includePlanning),
    logEstimatedTime,
  );
}

/** Imports a public MyAnimeList username directly via public JSON lists resolved on AniList. */
export async function importMalUserAction(
  username: string,
  includePlanning = true,
  logEstimatedTime = true,
): Promise<ActionResult<{ imported: number; skipped: number; unmatched: number; sessionsLogged: number; secondsLogged: number }>> {
  const user = await requireUser();
  if (!bulkImportLimiter(user.id).allowed) {
    return { ok: false, error: "Please wait a minute before starting another import." };
  }
  const clean = username.trim().replace(/^@/, "");
  if (!clean) return { ok: false, error: "Enter your MyAnimeList username." };

  try {
    const { matched, unmatched } = await fetchMalUserList(clean, includePlanning);
    if (matched.length === 0) {
      return { ok: false, error: `No public MyAnimeList entries found for "${clean}".` };
    }
    const counts = await saveImportedList(user, matched, logEstimatedTime);
    return { ok: true, data: { ...counts, unmatched } };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Could not import from MyAnimeList." };
  }
}

/** Imports a MyAnimeList XML export file (anime or manga list) resolved via AniList metadata. */
export async function importMalXmlAction(
  xmlText: string,
  includePlanning = true,
  logEstimatedTime = true,
): Promise<ActionResult<{ imported: number; skipped: number; unmatched: number; sessionsLogged: number; secondsLogged: number }>> {
  const user = await requireUser();
  if (!bulkImportLimiter(user.id).allowed) {
    return { ok: false, error: "Please wait a minute before starting another import." };
  }
  if (!xmlText || xmlText.length > MAX_UPLOAD_BYTES) {
    return { ok: false, error: "File is empty or larger than 10 MB." };
  }

  const parsed = parseMalXml(xmlText);
  if (parsed.length === 0) {
    return { ok: false, error: "Could not find any anime or manga entries in that XML file." };
  }

  try {
    const { matched, unmatched } = await resolveMalList(parsed, includePlanning);
    if (matched.length === 0) {
      return { ok: false, error: "None of the entries in that file could be matched." };
    }
    const counts = await saveImportedList(user, matched, logEstimatedTime);
    return { ok: true, data: { ...counts, unmatched } };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Could not import MyAnimeList XML." };
  }
}

/** Estimates and logs historical sessions for completed/in-progress library titles that have zero logged sessions. */
export async function backfillLibraryHoursAction(): Promise<ActionResult<{ sessionsLogged: number; secondsLogged: number }>> {
  const user = await requireUser();
  if (!bulkImportLimiter(user.id).allowed) {
    return { ok: false, error: "Please wait a minute before starting another import." };
  }
  const res = await backfillUserLibraryHours(db, user.id);
  revalidatePath("/library");
  revalidatePath("/dashboard");
  revalidatePath("/stats");
  revalidatePath("/log");
  revalidatePath("/ranking");
  if (user.username) revalidatePath(`/u/${user.username}`);
  return { ok: true, data: { sessionsLogged: res.sessionsLogged, secondsLogged: res.secondsLogged } };
}

/** Imports immersion sessions from an immersionlog CSV, Toggl Detailed CSV, or generic spreadsheet. */
export async function importSessionsCsvAction(
  csvText: string,
): Promise<ActionResult<{ imported: number; duplicates: number; skipped: number; format: CsvImportFormat }>> {
  const user = await requireUser();
  if (!bulkImportLimiter(user.id).allowed) {
    return { ok: false, error: "Please wait a minute before starting another import." };
  }
  if (!csvText || csvText.length > MAX_UPLOAD_BYTES) {
    return { ok: false, error: "File is empty or larger than 10 MB." };
  }

  const tz = user.timezone ?? "UTC";
  const parsed = parseSessionsCsv(csvText, tz);
  if (parsed.rows.length === 0) {
    return {
      ok: false,
      error: "No valid session rows found. Make sure your CSV has date and duration columns.",
    };
  }

  const [existingSessions, userLibrary] = await Promise.all([
    db
      .select({ startedAt: immersionSessions.startedAt, durationSeconds: immersionSessions.durationSeconds })
      .from(immersionSessions)
      .where(eq(immersionSessions.userId, user.id)),
    db.query.libraryEntries.findMany({
      where: eq(libraryEntries.userId, user.id),
      with: { mediaItem: { columns: { id: true, title: true, titleNative: true } } },
    }),
  ]);

  const seen = new Set(existingSessions.map((s) => `${s.startedAt.getTime()}:${s.durationSeconds}`));
  const titleToId = new Map<string, string>();
  for (const e of userLibrary) {
    titleToId.set(e.mediaItem.title.toLowerCase(), e.mediaItem.id);
    if (e.mediaItem.titleNative) titleToId.set(e.mediaItem.titleNative.toLowerCase(), e.mediaItem.id);
  }

  const toInsert: (typeof immersionSessions.$inferInsert)[] = [];
  let duplicates = 0;

  for (const row of parsed.rows) {
    const key = `${row.startedAt.getTime()}:${row.durationSeconds}`;
    if (seen.has(key)) {
      duplicates++;
      continue;
    }
    seen.add(key);

    const matchedId = row.label ? (titleToId.get(row.label.toLowerCase()) ?? null) : null;
    toInsert.push({
      userId: user.id,
      mediaItemId: matchedId,
      mediaType: row.mediaType,
      label: matchedId ? null : row.label,
      startedAt: row.startedAt,
      durationSeconds: row.durationSeconds,
      amount: row.amount,
      amountUnit: row.amountUnit,
      notes: row.notes,
    });
  }

  if (toInsert.length > 0) {
    await insertInChunks(toInsert, (chunk) => db.insert(immersionSessions).values(chunk));
  }

  revalidatePath("/dashboard");
  revalidatePath("/stats");
  revalidatePath("/log");
  revalidatePath("/library");

  return {
    ok: true,
    data: {
      imported: toInsert.length,
      duplicates,
      skipped: parsed.skipped,
      format: parsed.format,
    },
  };
}

/** Restores sessions, library entries, goals, and grammar/kanji progress from an immersionlog JSON backup. */
export async function importJsonBackupAction(
  jsonText: string,
): Promise<ActionResult<{ sessions: number; library: number; goals: number; grammar: number; kanji: number; duplicates: number }>> {
  const user = await requireUser();
  if (!bulkImportLimiter(user.id).allowed) {
    return { ok: false, error: "Please wait a minute before starting another import." };
  }
  if (!jsonText || jsonText.length > MAX_UPLOAD_BYTES) {
    return { ok: false, error: "File is empty or larger than 10 MB." };
  }

  const parsed = parseJsonBackup(jsonText);
  if (!parsed) {
    return { ok: false, error: "That file does not look like an immersionlog JSON backup." };
  }

  const [existingSessions, existingGoals, userLibrary] = await Promise.all([
    db
      .select({ startedAt: immersionSessions.startedAt, durationSeconds: immersionSessions.durationSeconds })
      .from(immersionSessions)
      .where(eq(immersionSessions.userId, user.id)),
    db
      .select({ title: goals.title, startDate: goals.startDate, endDate: goals.endDate })
      .from(goals)
      .where(eq(goals.userId, user.id)),
    db.query.libraryEntries.findMany({
      where: eq(libraryEntries.userId, user.id),
      with: { mediaItem: { columns: { id: true, title: true, titleNative: true, source: true, sourceId: true } } },
    }),
  ]);

  const bySourceKey = new Map<string, string>();
  const byTitleKey = new Map<string, string>();
  for (const e of userLibrary) {
    if (e.mediaItem.source !== "manual" && e.mediaItem.sourceId) {
      bySourceKey.set(`${e.mediaItem.source}:${e.mediaItem.sourceId}`, e.mediaItem.id);
    }
    byTitleKey.set(e.mediaItem.title.toLowerCase(), e.mediaItem.id);
    if (e.mediaItem.titleNative) byTitleKey.set(e.mediaItem.titleNative.toLowerCase(), e.mediaItem.id);
  }

  // Match external items already present in the shared mediaItems table by (source, sourceId).
  const sourceIdsNeeded = new Set<string>();
  for (const item of parsed.library) {
    if (item.mediaSource !== "manual" && item.mediaSourceId) {
      const k = `${item.mediaSource}:${item.mediaSourceId}`;
      if (!bySourceKey.has(k)) sourceIdsNeeded.add(item.mediaSourceId);
    }
  }
  for (const s of parsed.sessions) {
    if (s.mediaSource && s.mediaSource !== "manual" && s.mediaSourceId) {
      const k = `${s.mediaSource}:${s.mediaSourceId}`;
      if (!bySourceKey.has(k)) sourceIdsNeeded.add(s.mediaSourceId);
    }
  }

  if (sourceIdsNeeded.size > 0) {
    const idList = [...sourceIdsNeeded];
    for (let i = 0; i < idList.length; i += BATCH_SIZE) {
      const matched = await db
        .select({ id: mediaItems.id, source: mediaItems.source, sourceId: mediaItems.sourceId, title: mediaItems.title })
        .from(mediaItems)
        .where(inArray(mediaItems.sourceId, idList.slice(i, i + BATCH_SIZE)));
      for (const m of matched) {
        if (m.source !== "manual" && m.sourceId) {
          bySourceKey.set(`${m.source}:${m.sourceId}`, m.id);
        }
        if (!byTitleKey.has(m.title.toLowerCase())) {
          byTitleKey.set(m.title.toLowerCase(), m.id);
        }
      }
    }
  }

  // Match remaining library titles against existing items in mediaItems (shared catalog or user's manual items).
  const titlesNeeded = new Set<string>();
  for (const item of parsed.library) {
    const sk = item.mediaSource !== "manual" && item.mediaSourceId ? `${item.mediaSource}:${item.mediaSourceId}` : null;
    if ((!sk || !bySourceKey.has(sk)) && !byTitleKey.has(item.mediaTitle.toLowerCase())) {
      titlesNeeded.add(item.mediaTitle);
    }
  }
  if (titlesNeeded.size > 0) {
    const titleList = [...titlesNeeded];
    for (let i = 0; i < titleList.length; i += 200) {
      const slice = titleList.slice(i, i + 200);
      const matched = await db
        .select({ id: mediaItems.id, title: mediaItems.title, source: mediaItems.source, createdBy: mediaItems.createdBy })
        .from(mediaItems)
        .where(
          and(
            inArray(mediaItems.title, slice),
            or(eq(mediaItems.createdBy, user.id), inArray(mediaItems.source, ["anilist", "vndb", "tmdb", "jiten", "jikan", "syosetu"])),
          ),
        );
      for (const m of matched) {
        if (!byTitleKey.has(m.title.toLowerCase())) {
          byTitleKey.set(m.title.toLowerCase(), m.id);
        }
      }
    }
  }

  let libraryRestored = 0;
  let duplicates = 0;
  const entryValues: (typeof libraryEntries.$inferInsert)[] = [];

  for (const item of parsed.library) {
    const sk = item.mediaSource !== "manual" && item.mediaSourceId ? `${item.mediaSource}:${item.mediaSourceId}` : null;
    let mediaItemId = (sk ? bySourceKey.get(sk) : undefined) ?? byTitleKey.get(item.mediaTitle.toLowerCase());

    if (!mediaItemId) {
      const [created] = await db
        .insert(mediaItems)
        .values({
          type: item.mediaType,
          title: item.mediaTitle,
          source: "manual",
          totalAmount: item.totalAmount,
          totalUnit: item.totalUnit,
          createdBy: user.id,
        })
        .returning({ id: mediaItems.id });
      mediaItemId = created.id;
      byTitleKey.set(item.mediaTitle.toLowerCase(), mediaItemId);
    }

    entryValues.push({
      userId: user.id,
      mediaItemId,
      status: item.status,
      progress: item.progress,
      progressUnit: item.progressUnit ?? MEDIA_TYPE_META[item.mediaType].defaultUnit,
      rating: item.rating,
      notes: item.notes,
      startedAt: item.startedAt,
      finishedAt: item.finishedAt,
    });
  }

  if (entryValues.length > 0) {
    await insertInChunks(entryValues, async (chunk) => {
      const inserted = await db
        .insert(libraryEntries)
        .values(chunk)
        .onConflictDoNothing({ target: [libraryEntries.userId, libraryEntries.mediaItemId] })
        .returning({ id: libraryEntries.id });
      libraryRestored += inserted.length;
      duplicates += chunk.length - inserted.length;
    });
  }

  const seenSessions = new Set(existingSessions.map((s) => `${s.startedAt.getTime()}:${s.durationSeconds}`));
  const sessionValues: (typeof immersionSessions.$inferInsert)[] = [];

  for (const s of parsed.sessions) {
    const key = `${s.startedAt.getTime()}:${s.durationSeconds}`;
    if (seenSessions.has(key)) {
      duplicates++;
      continue;
    }
    seenSessions.add(key);

    const sk = s.mediaSource && s.mediaSource !== "manual" && s.mediaSourceId ? `${s.mediaSource}:${s.mediaSourceId}` : null;
    const mediaItemId =
      (sk ? bySourceKey.get(sk) : undefined) ??
      (s.mediaTitle ? byTitleKey.get(s.mediaTitle.toLowerCase()) : undefined) ??
      null;

    sessionValues.push({
      userId: user.id,
      mediaItemId,
      mediaType: s.mediaType,
      label: mediaItemId ? s.label : s.label ?? s.mediaTitle,
      startedAt: s.startedAt,
      durationSeconds: s.durationSeconds,
      amount: s.amount,
      amountUnit: s.amountUnit,
      notes: s.notes,
    });
  }

  if (sessionValues.length > 0) {
    await insertInChunks(sessionValues, (chunk) => db.insert(immersionSessions).values(chunk));
  }

  const seenGoals = new Set(existingGoals.map((g) => `${g.title.toLowerCase()}:${g.startDate}:${g.endDate}`));
  const goalValues: (typeof goals.$inferInsert)[] = [];
  for (const g of parsed.goals) {
    const key = `${g.title.toLowerCase()}:${g.startDate}:${g.endDate}`;
    if (seenGoals.has(key)) {
      duplicates++;
      continue;
    }
    seenGoals.add(key);
    goalValues.push({
      userId: user.id,
      title: g.title,
      metric: g.metric,
      mediaType: g.mediaType,
      target: g.target,
      startDate: g.startDate,
      endDate: g.endDate,
    });
  }

  if (goalValues.length > 0) {
    await insertInChunks(goalValues, (chunk) => db.insert(goals).values(chunk));
  }

  let grammarRestored = 0;
  if (parsed.grammarProgress.length > 0) {
    const rows: (typeof grammarProgress.$inferInsert)[] = parsed.grammarProgress.map((p) => ({
      userId: user.id,
      pointId: p.pointId,
      stage: p.stage,
      nextReviewAt: p.nextReviewAt,
      lastReviewedAt: p.lastReviewedAt,
      timesCorrect: p.timesCorrect,
      timesWrong: p.timesWrong,
      streak: p.streak,
      unlockedAt: p.unlockedAt,
      burned: p.burned,
    }));
    await insertInChunks(rows, async (chunk) => {
      const inserted = await db
        .insert(grammarProgress)
        .values(chunk)
        .onConflictDoNothing({ target: [grammarProgress.userId, grammarProgress.pointId] })
        .returning({ id: grammarProgress.id });
      grammarRestored += inserted.length;
    });
  }

  let kanjiRestored = 0;
  if (parsed.kanjiProgress.length > 0) {
    const rows: (typeof kanjiProgress.$inferInsert)[] = parsed.kanjiProgress.map((p) => ({
      userId: user.id,
      kanji: p.kanji,
      stage: p.stage,
      nextReviewAt: p.nextReviewAt,
      lastReviewedAt: p.lastReviewedAt,
      timesCorrect: p.timesCorrect,
      timesWrong: p.timesWrong,
      streak: p.streak,
      unlockedAt: p.unlockedAt,
      burned: p.burned,
    }));
    await insertInChunks(rows, async (chunk) => {
      const inserted = await db
        .insert(kanjiProgress)
        .values(chunk)
        .onConflictDoNothing({ target: [kanjiProgress.userId, kanjiProgress.kanji] })
        .returning({ id: kanjiProgress.id });
      kanjiRestored += inserted.length;
    });
  }

  revalidatePath("/dashboard");
  revalidatePath("/stats");
  revalidatePath("/log");
  revalidatePath("/library");
  revalidatePath("/goals");
  revalidatePath("/grammar");
  revalidatePath("/kanji");

  return {
    ok: true,
    data: {
      sessions: sessionValues.length,
      library: libraryRestored,
      goals: goalValues.length,
      grammar: grammarRestored,
      kanji: kanjiRestored,
      duplicates,
    },
  };
}
