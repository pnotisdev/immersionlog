import "server-only";
import { and, desc, eq, gte, lt, lte, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { type Db, db } from "@/db";
import { MEDIA_TYPES, type MediaType, UNITS, type Unit, activeTimers, immersionSessions, libraryEntries, mediaItems } from "@/db/schema";
import { dayEnd, dayKey, dayStart } from "@/lib/dates";
import { mergeWebhookNotes } from "@/lib/ext-webhook";
import { formatDate, formatDuration } from "@/lib/format";
import { importRateLimit } from "@/lib/import-rate-limit";
import { isOthersManualItem } from "./item-access";
import { recordManualText } from "./listening-store";
import { MEDIA_TYPE_META } from "@/lib/media";
import { upsertExternalItem } from "@/lib/media-upsert";
import { createRateLimiter } from "@/lib/rate-limit";
import { findImporter, importFromUrl } from "@/lib/sources";
import { analyzeJapaneseTranscript } from "@/lib/transcript-analyzer";

export type ServiceResult<T = undefined> = { ok: true; data: T } | { ok: false; error: string };

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
/** The database, or a transaction to run the query in. */
type Executor = Db | Tx;

const NO_TIMER = "No running timer";

export const optionalInt = z.coerce.number().int().min(0).nullable().optional().or(z.literal(""));
export const optionalUnit = z.enum(UNITS).nullable().optional().or(z.literal(""));

export const sessionInputSchema = z.object({
  mediaItemId: z.string().uuid().nullable().optional().or(z.literal("")),
  mediaType: z.enum(MEDIA_TYPES),
  label: z.string().trim().max(200).nullable().optional().or(z.literal("")),
  /** ISO timestamp (UTC instant). */
  startedAt: z.string().datetime({ offset: true }),
  durationSeconds: z.coerce.number().int().min(30, "A session must be at least 30 seconds").max(24 * 3600),
  amount: optionalInt,
  amountUnit: optionalUnit,
  notes: z.string().trim().max(5000).nullable().optional().or(z.literal("")),
  transcriptRaw: z.string().max(250_000).nullable().optional(),
});
export type SessionInput = z.infer<typeof sessionInputSchema>;

export const startTimerSchema = z.object({
  mediaItemId: z.string().uuid().nullable().optional().or(z.literal("")),
  mediaType: z.enum(MEDIA_TYPES),
  label: z.string().trim().max(200).nullable().optional().or(z.literal("")),
});

export const stopTimerSchema = z.object({
  durationSeconds: z.coerce.number().int().min(0).optional(),
  amount: optionalInt,
  amountUnit: optionalUnit,
  notes: z.string().trim().max(5000).nullable().optional().or(z.literal("")),
  transcriptRaw: z.string().max(250_000).nullable().optional(),
});

export const updateTimerSchema = z.object({
  what: startTimerSchema.optional(),
  startedAt: z.string().datetime({ offset: true }).optional(),
});

const writeRateLimit = createRateLimiter({ limit: 40, windowMs: 60_000 });
export function checkWriteRateLimit(userId: string): { ok: false; error: string } | null {
  return writeRateLimit(userId).allowed ? null : { ok: false, error: "That's a lot of entries at once. Wait a minute and try again." };
}

const FUTURE_SLACK_MS = 5 * 60_000;
export const DAY_SECONDS = 24 * 3600;
const EARLIEST = new Date("2000-01-01T00:00:00Z");

export function normalizeSessionInput(v: SessionInput) {
  return {
    mediaItemId: v.mediaItemId || null,
    mediaType: v.mediaType,
    label: v.label || null,
    startedAt: new Date(v.startedAt),
    durationSeconds: v.durationSeconds,
    amount: v.amount === "" || v.amount == null ? null : v.amount,
    amountUnit: v.amountUnit || null,
    notes: v.notes || null,
  };
}

export async function checkTimes(
  userId: string,
  tz: string,
  startedAt: Date,
  durationSeconds: number,
  excludeId?: string,
  q: Executor = db,
): Promise<string | null> {
  if (startedAt < EARLIEST) return "That date is too far back.";
  if (startedAt.getTime() + durationSeconds * 1000 > Date.now() + FUTURE_SLACK_MS) {
    return "That session ends in the future. Check the start time and duration.";
  }
  const key = dayKey(startedAt, tz);
  const [row] = await q
    .select({ total: sql<number>`coalesce(sum(${immersionSessions.durationSeconds}), 0)::int` })
    .from(immersionSessions)
    .where(
      and(
        eq(immersionSessions.userId, userId),
        gte(immersionSessions.startedAt, dayStart(key, tz)),
        lt(immersionSessions.startedAt, dayEnd(key, tz)),
        excludeId ? ne(immersionSessions.id, excludeId) : undefined,
      ),
    );
  const logged = row?.total ?? 0;
  if (logged + durationSeconds > DAY_SECONDS) {
    const left = Math.max(0, DAY_SECONDS - logged);
    return `You've already logged ${formatDuration(logged)} on ${formatDate(key)}; a day only has 24 hours${left >= 60 ? ` (${formatDuration(left)} left)` : ""}.`;
  }
  return null;
}

export async function canUseItem(userId: string, mediaItemId: string): Promise<typeof mediaItems.$inferSelect | null> {
  const item = await db.query.mediaItems.findFirst({ where: eq(mediaItems.id, mediaItemId) });
  if (!item) return null;
  if (item.source !== "manual" || item.createdBy === userId) return item;
  const entry = await db.query.libraryEntries.findFirst({
    where: and(eq(libraryEntries.userId, userId), eq(libraryEntries.mediaItemId, mediaItemId)),
    columns: { id: true },
  });
  return entry ? item : null;
}

export async function resolveLinkLabel<T extends { mediaItemId: string | null; mediaType: MediaType; label: string | null }>(
  userId: string,
  v: T,
): Promise<T> {
  if (v.mediaItemId || !v.label || !findImporter(v.label)) return v;
  if (!importRateLimit(userId).allowed) return v;
  try {
    const { result } = await importFromUrl(v.label, { hintType: v.mediaType });
    const item = await upsertExternalItem(db, result, userId);
    return { ...v, mediaItemId: item.id, mediaType: result.mediaType, label: null };
  } catch (err) {
    console.warn("[sessions] link label not resolved:", v.label.slice(0, 200), err instanceof Error ? err.message : err);
    return v;
  }
}

export async function applyProgress(
  userId: string,
  tz: string,
  mediaItemId: string | null,
  amountDelta: number,
  unit: string | null,
  q: Executor = db,
) {
  if (!mediaItemId) return;
  const item = await q.query.mediaItems.findFirst({ where: eq(mediaItems.id, mediaItemId) });
  if (!item) return;

  const today = dayKey(new Date(), tz);
  await q
    .insert(libraryEntries)
    .values({
      userId,
      mediaItemId,
      status: "active",
      progressUnit: item.totalUnit ?? MEDIA_TYPE_META[item.type].defaultUnit,
      startedAt: today,
    })
    .onConflictDoNothing({ target: [libraryEntries.userId, libraryEntries.mediaItemId] });

  const entry = await q.query.libraryEntries.findFirst({
    where: and(eq(libraryEntries.userId, userId), eq(libraryEntries.mediaItemId, mediaItemId)),
  });
  if (!entry) return;

  const set: Partial<typeof libraryEntries.$inferInsert> = { updatedAt: new Date() };
  if (entry.status === "planning") {
    set.status = "active";
    set.startedAt = entry.startedAt ?? today;
  }
  if (amountDelta !== 0 && unit && unit === entry.progressUnit) {
    set.progress = Math.max(0, entry.progress + amountDelta);
    if (item.totalAmount && item.totalUnit === unit && set.progress >= item.totalAmount) {
      set.progress = item.totalAmount;
      if (entry.status !== "finished") {
        set.status = "finished";
        set.finishedAt = entry.finishedAt ?? today;
      }
    }
  }
  await q.update(libraryEntries).set(set).where(eq(libraryEntries.id, entry.id));
}

/** How far apart two auto-tracked pieces of one title may be and still be one session. */
export const AUTO_MERGE_GAP_MS = 5 * 60_000;

/**
 * Adds an auto-tracked piece to the user's session just before it when that one is the same
 * title, logged by the same tool, and ended at most AUTO_MERGE_GAP_MS earlier. Trackers send
 * long sittings in chunks (and extension 2.2.0 cut YouTube into a session a minute), which
 * would otherwise each be their own entry in the feed. Null when there is nothing to join.
 */
async function extendAutoTrackedSession(
  userId: string,
  tz: string,
  v: ReturnType<typeof normalizeSessionInput>,
): Promise<ServiceResult<{ id: string }> | null> {
  if (!v.mediaItemId && !v.label) return null;
  const start = v.startedAt.getTime();
  const prev = await db.query.immersionSessions.findFirst({
    where: and(
      eq(immersionSessions.userId, userId),
      lte(immersionSessions.startedAt, v.startedAt),
      gte(immersionSessions.startedAt, new Date(start - DAY_SECONDS * 1000 - AUTO_MERGE_GAP_MS)),
    ),
    orderBy: [desc(immersionSessions.startedAt)],
  });
  if (!prev || prev.mediaType !== v.mediaType) return null;
  if (v.mediaItemId ? prev.mediaItemId !== v.mediaItemId : prev.mediaItemId || prev.label !== v.label) return null;
  const gap = start - (prev.startedAt.getTime() + prev.durationSeconds * 1000);
  // A small overlap is the trackers' rounding; a big one is two tabs, which shouldn't add up.
  if (gap < -60_000 || gap > AUTO_MERGE_GAP_MS) return null;
  if (prev.amountUnit && v.amountUnit && prev.amountUnit !== v.amountUnit) return null;

  const durationSeconds = prev.durationSeconds + v.durationSeconds;
  if (durationSeconds > DAY_SECONDS) return null;
  const notes = mergeWebhookNotes(prev.notes, v.notes, durationSeconds);
  if (!notes) return null;
  const timeError = await checkTimes(userId, tz, prev.startedAt, durationSeconds, prev.id);
  if (timeError) return { ok: false, error: timeError };

  const amount = prev.amount == null && v.amount == null ? null : (prev.amount ?? 0) + (v.amount ?? 0);
  await db
    .update(immersionSessions)
    .set({ durationSeconds, amount, amountUnit: prev.amountUnit ?? v.amountUnit, notes, updatedAt: new Date() })
    .where(eq(immersionSessions.id, prev.id));
  await applyProgress(userId, tz, v.mediaItemId, v.amount ?? 0, v.amountUnit);
  return { ok: true, data: { id: prev.id } };
}

export async function createUserSession(
  userId: string,
  tz: string,
  input: SessionInput,
  opts: { joinAutoTracked?: boolean } = {},
): Promise<ServiceResult<{ id: string }>> {
  const limited = checkWriteRateLimit(userId);
  if (limited) return limited;
  const parsed = sessionInputSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };

  const v = await resolveLinkLabel(userId, normalizeSessionInput(parsed.data));
  const item = v.mediaItemId ? await canUseItem(userId, v.mediaItemId) : null;
  if (v.mediaItemId && !item) return { ok: false, error: "Media item not found" };
  if (opts.joinAutoTracked) {
    const joined = await extendAutoTrackedSession(userId, tz, v);
    if (joined) return joined;
  }
  const timeError = await checkTimes(userId, tz, v.startedAt, v.durationSeconds);
  if (timeError) return { ok: false, error: timeError };

  const [row] = await db
    .insert(immersionSessions)
    .values({ userId, ...v })
    .returning({ id: immersionSessions.id });

  await applyProgress(userId, tz, v.mediaItemId, v.amount ?? 0, v.amountUnit);

  const rawTx = parsed.data.transcriptRaw?.trim();
  if (rawTx && rawTx.length >= 15 && item) {
    try {
      // The analysis describes the title to everyone, so on a shared one it only fills a gap ("Re-analyze" on the
      // title's page replaces it) and one another member typed in is left alone. The words count for this session either way.
      if (!isOthersManualItem(item, userId) && (item.source === "manual" || !item.metadata?.transcriptAnalysis)) {
        const analysis = analyzeJapaneseTranscript({
          raw: rawTx,
          captionSource: "pasted",
          durationSeconds: v.durationSeconds,
        });
        await db
          .update(mediaItems)
          .set({
            metadata: sql`coalesce(${mediaItems.metadata}, '{}'::jsonb) || jsonb_build_object('transcriptAnalysis', ${JSON.stringify(analysis)}::jsonb)`,
          })
          .where(eq(mediaItems.id, item.id));
      }
      await recordManualText(row.id, item.id, v.durationSeconds, rawTx);
    } catch (err) {
      console.warn("[sessions] inline transcript analysis skipped:", err instanceof Error ? err.message : err);
    }
  }

  return { ok: true, data: { id: row.id } };
}

function timedSeconds(timer: typeof activeTimers.$inferSelect, now = Date.now()): number {
  const end = timer.pausedAt ? timer.pausedAt.getTime() : now;
  return Math.max(0, Math.round((end - timer.startedAt.getTime()) / 1000) - timer.pausedSeconds);
}

export async function stopUserTimer(
  userId: string,
  tz: string,
  input: z.infer<typeof stopTimerSchema>,
): Promise<ServiceResult<{ id: string | null; durationSeconds: number }>> {
  const parsed = stopTimerSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid input" };
  const amount = parsed.data.amount === "" || parsed.data.amount == null ? null : parsed.data.amount;
  const amountUnit = (parsed.data.amountUnit || null) as Unit | null;

  // One transaction, so a failed save leaves the timer running instead of losing it.
  // Deleting the timer is what claims it: when two stops race (the site, the extension
  // and MCP all call this), the second waits on the row lock, then deletes nothing.
  try {
    return await db.transaction(async (tx) => {
      const [timer] = await tx.delete(activeTimers).where(eq(activeTimers.userId, userId)).returning();
      if (!timer) return { ok: false as const, error: NO_TIMER };

      const timed = timedSeconds(timer);
      const durationSeconds = Math.min(DAY_SECONDS, timed, parsed.data.durationSeconds ?? timed);
      if (durationSeconds < 30) return { ok: true as const, data: { id: null, durationSeconds } };

      const timeError = await checkTimes(userId, tz, timer.startedAt, durationSeconds, undefined, tx);
      if (timeError) throw new KeepTimer(timeError);

      const [row] = await tx
        .insert(immersionSessions)
        .values({
          userId,
          mediaItemId: timer.mediaItemId,
          mediaType: timer.mediaType,
          label: timer.label,
          startedAt: timer.startedAt,
          durationSeconds,
          amount,
          amountUnit,
          notes: parsed.data.notes || null,
        })
        .returning({ id: immersionSessions.id });

      await applyProgress(userId, tz, timer.mediaItemId, amount ?? 0, amountUnit, tx);
      return { ok: true as const, data: { id: row.id, durationSeconds } };
    });
  } catch (err) {
    if (err instanceof KeepTimer) return { ok: false, error: err.message };
    throw err;
  }
}

/** Thrown inside the stop transaction to roll back the timer's deletion with a message for the user. */
class KeepTimer extends Error {}

export async function startUserTimer(
  userId: string,
  tz: string,
  input: z.infer<typeof startTimerSchema>,
): Promise<ServiceResult<{ savedPrevious: boolean }>> {
  const limited = checkWriteRateLimit(userId);
  if (limited) return limited;
  const parsed = startTimerSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid input" };

  let savedPrevious = false;
  const running = await db.query.activeTimers.findFirst({ where: eq(activeTimers.userId, userId), columns: { userId: true } });
  if (running) {
    const stopped = await stopUserTimer(userId, tz, {});
    // NO_TIMER: another request stopped it in the meantime, so there's nothing left to save.
    if (!stopped.ok && stopped.error !== NO_TIMER) return { ok: false, error: `Couldn't save the running timer: ${stopped.error}` };
    savedPrevious = stopped.ok && stopped.data.id !== null;
  }
  const v = await resolveLinkLabel(userId, {
    mediaItemId: parsed.data.mediaItemId || null,
    mediaType: parsed.data.mediaType,
    label: parsed.data.label || null,
  });

  let mediaType = v.mediaType;
  const mediaItemId = v.mediaItemId;
  if (mediaItemId) {
    const item = await canUseItem(userId, mediaItemId);
    if (!item) return { ok: false, error: "Media item not found" };
    mediaType = item.type;
  }

  await db
    .insert(activeTimers)
    .values({ userId, mediaItemId, mediaType, label: v.label || null, startedAt: new Date() })
    .onConflictDoUpdate({
      target: activeTimers.userId,
      set: { mediaItemId, mediaType, label: v.label || null, startedAt: new Date(), pausedAt: null, pausedSeconds: 0 },
    });
  return { ok: true, data: { savedPrevious } };
}

export async function pauseUserTimer(userId: string): Promise<ServiceResult> {
  const rows = await db
    .update(activeTimers)
    .set({ pausedAt: new Date() })
    .where(and(eq(activeTimers.userId, userId), sql`${activeTimers.pausedAt} is null`))
    .returning({ userId: activeTimers.userId });
  if (!rows.length) return { ok: false, error: NO_TIMER };
  return { ok: true, data: undefined };
}

export async function resumeUserTimer(userId: string): Promise<ServiceResult> {
  const rows = await db
    .update(activeTimers)
    .set({
      pausedSeconds: sql`${activeTimers.pausedSeconds} + greatest(0, round(extract(epoch from (now() - ${activeTimers.pausedAt}))))::int`,
      pausedAt: null,
    })
    .where(and(eq(activeTimers.userId, userId), sql`${activeTimers.pausedAt} is not null`))
    .returning({ userId: activeTimers.userId });
  if (!rows.length) return { ok: false, error: "The timer isn't paused" };
  return { ok: true, data: undefined };
}
