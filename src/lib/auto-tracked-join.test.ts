import { beforeAll, beforeEach, expect, it, vi } from "vitest";
import type { Db } from "@/db";
import * as schema from "@/db/schema";
import { migratedDb } from "./jiten-test-helpers";

const holder = vi.hoisted(() => ({ db: null as unknown as Record<PropertyKey, unknown> }));
vi.mock("@/db", async () => ({
  schema: await vi.importActual("@/db/schema"),
  db: new Proxy({}, { get: (_t, p) => { const v = holder.db[p]; return typeof v === "function" ? v.bind(holder.db) : v; } }),
}));
const { createUserSession } = await import("./session-service");

const AUTO = "Auto-tracked via Browser Extension";
let db: Db;
let video: string;
let other: string;
// Each test gets its own user, so the write rate limit and earlier rows stay out of the way.
let user = 0;

beforeAll(async () => {
  db = await migratedDb();
  holder.db = db as never;
  [video, other] = (
    await db
      .insert(schema.mediaItems)
      .values([
        { slug: "a", type: "youtube", title: "Can you learn Japanese", source: "youtube", sourceId: "a" },
        { slug: "b", type: "youtube", title: "Something else", source: "youtube", sourceId: "b" },
      ])
      .returning()
  ).map((r) => r.id);
}, 30_000);

let uid: string;
beforeEach(async () => {
  uid = `w${++user}`;
  await db.insert(schema.user).values({ id: uid, name: "W", email: `${uid}@example.com` });
});

const T0 = Date.now() - 3_600_000;
const piece = (minute: number, seconds: number, extra: Partial<Parameters<typeof createUserSession>[2]> = {}) =>
  createUserSession(
    uid,
    "UTC",
    { mediaItemId: video, mediaType: "youtube", startedAt: new Date(T0 + minute * 60_000).toISOString(), durationSeconds: seconds, notes: AUTO, ...extra },
    { joinAutoTracked: true },
  );
const rows = () => db.query.immersionSessions.findMany({ where: (s, { eq }) => eq(s.userId, uid), orderBy: (s, { asc }) => asc(s.startedAt) });

it("joins a minute-by-minute stream of one video into one session", async () => {
  const ids = [];
  for (const m of [0, 1, 2, 3, 4, 8, 10]) {
    const res = await piece(m, 60);
    expect(res.ok).toBe(true);
    if (res.ok) ids.push(res.data.id);
  }
  expect(new Set(ids).size).toBe(1);
  const [only, ...rest] = await rows();
  expect(rest).toHaveLength(0);
  expect(only.durationSeconds).toBe(420);
  expect(only.startedAt.getTime()).toBe(T0);
  expect(only.notes).toBe(AUTO);
});

it("starts a new session after a long break, for another video, or without the tool's note", async () => {
  await piece(0, 60);
  await piece(10, 60); // 9 minutes after the first ended
  await piece(11, 60, { mediaItemId: other });
  await piece(12, 60, { notes: "Watched with friends" });
  await createUserSession(uid, "UTC", { mediaItemId: video, mediaType: "youtube", startedAt: new Date(T0 + 13 * 60_000).toISOString(), durationSeconds: 60, notes: AUTO });
  expect((await rows()).map((r) => r.durationSeconds)).toEqual([60, 60, 60, 60, 60]);
});

it("adds up lookups and amounts", async () => {
  await piece(0, 60, { notes: `${AUTO} · 2 lookups (2.0/min)`, amount: 5, amountUnit: "pages" });
  await piece(1, 120, { notes: `${AUTO} · 4 lookups (2.0/min)`, amount: 3, amountUnit: "pages" });
  const [only] = await rows();
  expect(only.notes).toBe(`${AUTO} · 6 lookups (2.0/min)`);
  expect(only.amount).toBe(8);
});

it("keeps playback private, combines distinct ranges for completion and drops samples on deletion", async () => {
  const { eq } = await import("drizzle-orm");
  const { savePlayback, getSamples, indexVocabulary } = await import("./listening-store");
  const { getWordHistory, getVocabularyPicks } = await import("./vocabulary-queries");
  const { buildSample } = await import("./listening");
  const [item] = await db
    .insert(schema.mediaItems)
    .values({
      type: "youtube",
      source: "youtube",
      sourceId: "abcdefghijk",
      title: "Sample",
      metadata: { lengthSeconds: 100 },
    })
    .returning();
  const start = await piece(0, 60, { mediaItemId: item.id });
  if (!start.ok) throw new Error(start.error);
  const entry = () => db.query.libraryEntries.findFirst({ where: eq(schema.libraryEntries.userId, uid) });
  expect((await entry())?.status).toBe("active");
  const raw = "WEBVTT\n\n00:00:01.000 --> 00:00:03.000\n猫";
  const sample = await buildSample({ runtime: 100, runs: [[0, 60, 1, true]] }, 60, raw, 0);
  await savePlayback(uid, "UTC", start.data.id, sample);
  await piece(1, 60, { mediaItemId: item.id });
  await savePlayback(uid, "UTC", start.data.id, sample);
  expect((await entry())?.status).toBe("active");
  expect(await getWordHistory(uid)).toMatchObject([{ word: "猫", count: 2, titles: 1 }]);
  expect(await getWordHistory("u1")).toEqual([]);
  expect(await getSamples("u1", new Date(0), new Date())).toEqual([]);
  const later = await piece(12, 30, { mediaItemId: item.id });
  if (!later.ok) throw new Error(later.error);
  expect(later.data.id).not.toBe(start.data.id);
  await savePlayback(uid, "UTC", later.data.id, await buildSample({ runtime: 100, runs: [[60, 90, 1, true]] }, 30));
  expect((await entry())?.status).toBe("finished");
  expect(await getSamples(uid, new Date(0), new Date())).toHaveLength(3);
  await db.insert(schema.vocabularyLists).values({ userId: "u1", known: ["猫"], studying: ["犬"] });
  await indexVocabulary(item.id, "猫 犬 ".repeat(20));
  await db.update(schema.user).set({ publicProfile: false }).where(eq(schema.user.id, uid));
  expect(await getVocabularyPicks("u1", "", new Set())).toEqual([]);
  await db.update(schema.user).set({ publicProfile: true }).where(eq(schema.user.id, uid));
  expect(await getVocabularyPicks("u1", "Studying", new Set())).toMatchObject([{ id: item.id, percent: 50 }]);
  expect(await getVocabularyPicks("u1", "", new Set([item.id]))).toEqual([]);
  await db.delete(schema.immersionSessions).where(eq(schema.immersionSessions.id, start.data.id));
  expect(await getWordHistory(uid)).toEqual([]);
  expect(await db.query.listeningSamples.findMany({ where: eq(schema.listeningSamples.sessionId, start.data.id) })).toEqual([]);
});
