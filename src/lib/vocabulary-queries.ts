import "server-only";
import { and, desc, eq, exists, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  immersionSessions as sessions,
  listeningSamples as samples,
  mediaItems,
  titleVocabulary,
  user,
  vocabularyLists,
} from "@/db/schema";
import { coverage, wordMatcher } from "./vocabulary";

export async function getWordLists(userId: string) {
  return (
    (await db.query.vocabularyLists.findFirst({
      where: eq(vocabularyLists.userId, userId),
      columns: { known: true, studying: true, readings: true },
    })) ?? { known: [], studying: [], readings: {} }
  );
}

export async function getWordHistory(userId: string) {
  return db
    .select({
      word: sql<string>`term.key`,
      count: sql<number>`sum(term.value::int)`.mapWith(Number),
      titles: sql<number>`count(distinct ${sessions.mediaItemId})`.mapWith(Number),
      first: sql<string>`min(${sessions.startedAt})::text`,
      last: sql<string>`max(${sessions.startedAt})::text`,
    })
    .from(samples)
    .innerJoin(sessions, eq(sessions.id, samples.sessionId))
    .innerJoin(sql`lateral jsonb_each_text(${samples.data}->'words') as term`, sql`true`)
    .where(and(eq(sessions.userId, userId), sql`${samples.mediaItemId} is not distinct from ${sessions.mediaItemId}`))
    .groupBy(sql`term.key`)
    .orderBy(sql`sum(term.value::int) desc, term.key`);
}

export async function getVocabularyPicks(userId: string, filter: string, hideOwned: Set<string>) {
  const lists = await getWordLists(userId);
  const known = wordMatcher(lists.known, lists.readings),
    studying = wordMatcher(lists.studying, lists.readings);
  if (!known.size && !studying.size) return [];
  const visible = db
    .select({ id: sessions.id })
    .from(sessions)
    .innerJoin(user, eq(user.id, sessions.userId))
    .where(and(eq(sessions.mediaItemId, mediaItems.id), eq(sessions.hidden, false), eq(user.publicProfile, true), eq(user.banned, false)));
  const items = await db
    .select({
      id: mediaItems.id,
      slug: mediaItems.slug,
      title: mediaItems.title,
      titleNative: mediaItems.titleNative,
      metadata: mediaItems.metadata,
      words: titleVocabulary.words,
      readings: titleVocabulary.readings,
    })
    .from(titleVocabulary)
    .innerJoin(mediaItems, eq(mediaItems.id, titleVocabulary.mediaItemId))
    .where(and(eq(mediaItems.source, "youtube"), exists(visible), sql`${mediaItems.metadata}->>'adult' is distinct from 'true'`))
    .orderBy(desc(mediaItems.createdAt))
    .limit(250);
  return items
    .filter((v) => !hideOwned.has(v.id))
    .map(({ words, readings, ...item }) => ({ ...item, ...coverage(words, readings, known, studying) }))
    .filter(
      (p) => p.total >= 20 && (filter === "Studying" ? p.targets.length > 0 : filter ? p.band === filter : p.band || p.targets.length),
    )
    .sort((a, b) => b.targets.length - a.targets.length || (b.percent ?? 0) - (a.percent ?? 0))
    .slice(0, 6);
}
