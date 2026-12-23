import "server-only";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { immersionSessions, libraryEntries, listeningSamples, mediaItems, titleVocabulary } from "@/db/schema";
import { dayKey } from "./dates";
import { contentWords } from "./japanese-words";
import { coveredSeconds, exposure, type ListeningSample } from "./listening";
import { parseTranscriptInput } from "./transcript-analyzer";

/**
 * The words in a video's captions, which recommendations for every member draw on. So
 * captions a member sent only count when the video has none yet; `replace` is for the ones
 * this server got from YouTube itself.
 */
export async function indexVocabulary(mediaItemId: string, raw: string, { replace = false } = {}) {
  if (!replace && (await db.$count(titleVocabulary, eq(titleVocabulary.mediaItemId, mediaItemId)))) return;
  let analysed: Awaited<ReturnType<typeof contentWords>>;
  try {
    analysed = await contentWords(parseTranscriptInput(raw).joinedText);
  } catch (err) {
    // The vocabulary index is secondary to the transcript analysis that triggered it.
    console.warn("[vocabulary] caption index skipped:", err instanceof Error ? err.message : err);
    return;
  }
  const { words, readings } = analysed;
  if (!Object.keys(words).length) return;
  const insert = db.insert(titleVocabulary).values({ mediaItemId, words, readings });
  await (replace ? insert.onConflictDoUpdate({ target: titleVocabulary.mediaItemId, set: { words, readings } }) : insert.onConflictDoNothing());
}

// A transcript supplied alongside a manual log is an explicit session sample.
// Without player timestamps, exposure is an estimate based on that supplied text.
export async function recordManualText(sessionId: string, mediaItemId: string, seconds: number, raw: string) {
  const { joinedText } = parseTranscriptInput(raw);
  await db.insert(listeningSamples).values({
    sessionId,
    mediaItemId,
    data: {
      seconds,
      runs: [],
      runtime: null,
      dialogue: null,
      lookups: null,
      ...(await exposure(joinedText)),
    },
  });
}

export async function savePlayback(userId: string, tz: string, sessionId: string, data: ListeningSample) {
  await db.transaction(async (tx) => {
    const [session] = await tx
      .select({ mediaItemId: immersionSessions.mediaItemId, started: immersionSessions.startedAt })
      .from(immersionSessions)
      .where(and(eq(immersionSessions.userId, userId), eq(immersionSessions.id, sessionId)));
    if (!session) return;
    const id = session.mediaItemId;
    await tx.insert(listeningSamples).values({ sessionId, mediaItemId: id, data });
    if (!id || !data.runs.length) return;
    const owner = and(eq(libraryEntries.userId, userId), eq(libraryEntries.mediaItemId, id));
    await tx.select({ id: libraryEntries.id }).from(libraryEntries).where(owner).for("update");
    const item = await tx.query.mediaItems.findFirst({ where: eq(mediaItems.id, id) });
    if (item?.source !== "youtube" || !/^[\w-]{11}$/.test(item.sourceId ?? "")) return;
    if (["live", "upcoming"].includes(String(item.metadata?.broadcast))) return;
    const runtime = typeof item.metadata?.lengthSeconds === "number" ? item.metadata.lengthSeconds : data.runtime;
    if (!runtime || runtime <= 0) return;
    const rows = await tx
      .select({ runs: sql<ListeningSample["runs"]>`${listeningSamples.data}->'runs'` })
      .from(listeningSamples)
      .innerJoin(immersionSessions, eq(immersionSessions.id, listeningSamples.sessionId))
      .where(and(eq(immersionSessions.userId, userId), eq(immersionSessions.mediaItemId, id), eq(listeningSamples.mediaItemId, id)));
    if (
      coveredSeconds(
        rows.flatMap((r) => r.runs),
        runtime,
      ) >=
      runtime * 0.9
    ) {
      await tx
        .update(libraryEntries)
        .set({ status: "finished", finishedAt: dayKey(session.started, tz), updatedAt: new Date() })
        .where(and(owner, inArray(libraryEntries.status, ["active", "planning"])));
    }
  });
}

export function getSamples(userId: string, from: Date, to: Date) {
  return db
    .select({ sessionId: listeningSamples.sessionId, data: listeningSamples.data })
    .from(listeningSamples)
    .innerJoin(immersionSessions, eq(immersionSessions.id, listeningSamples.sessionId))
    .where(
      and(
        eq(immersionSessions.userId, userId),
        sql`${listeningSamples.mediaItemId} is not distinct from ${immersionSessions.mediaItemId}`,
        sql`${immersionSessions.startedAt} >= ${from.toISOString()} and ${immersionSessions.startedAt} < ${to.toISOString()}`,
      ),
    );
}

// A browser measurement is private and can fill a missing API runtime for that user only.
export async function playerRuntime(userId: string, id: string) {
  const [row] = await db
    .select({ seconds: sql<number>`(${listeningSamples.data}->>'runtime')::float8` })
    .from(listeningSamples)
    .innerJoin(immersionSessions, eq(immersionSessions.id, listeningSamples.sessionId))
    .where(
      and(
        eq(immersionSessions.userId, userId),
        eq(immersionSessions.mediaItemId, id),
        eq(listeningSamples.mediaItemId, id),
        sql`${listeningSamples.data}->>'runtime' is not null`,
      ),
    )
    .orderBy(desc(immersionSessions.startedAt))
    .limit(1);
  return row?.seconds ?? null;
}
