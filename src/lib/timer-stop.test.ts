import { sql } from "drizzle-orm";
import { beforeAll, beforeEach, expect, it, vi } from "vitest";
import type { Db } from "@/db";
import * as schema from "@/db/schema";
import { migratedDb } from "./jiten-test-helpers";

const holder = vi.hoisted(() => ({ db: null as unknown as Record<PropertyKey, unknown> }));
vi.mock("@/db", async () => ({
  schema: await vi.importActual("@/db/schema"),
  db: new Proxy({}, { get: (_t, p) => { const v = holder.db[p]; return typeof v === "function" ? v.bind(holder.db) : v; } }),
}));
const { startUserTimer, stopUserTimer } = await import("./session-service");

let db: Db;
let user = 0;
let uid: string;
// A fixed day in the past, so the 24-hour check never straddles midnight while the tests run.
const STARTED = new Date("2026-01-10T10:00:00Z");

beforeAll(async () => {
  db = await migratedDb();
  holder.db = db as never;
}, 30_000);

beforeEach(async () => {
  uid = `t${++user}`;
  await db.insert(schema.user).values({ id: uid, name: "T", email: `${uid}@example.com` });
  await db.insert(schema.activeTimers).values({ userId: uid, mediaType: "anime", label: "Frieren", startedAt: STARTED });
});

const sessions = () => db.query.immersionSessions.findMany({ where: (s, { eq }) => eq(s.userId, uid) });
const timer = () => db.query.activeTimers.findFirst({ where: (t, { eq }) => eq(t.userId, uid) });

it("saves one session when two stops race", async () => {
  const results = await Promise.all([
    stopUserTimer(uid, "UTC", { durationSeconds: 3600 }),
    stopUserTimer(uid, "UTC", { durationSeconds: 3600 }),
  ]);
  expect(results.filter((r) => r.ok)).toHaveLength(1);
  expect(results.find((r) => !r.ok)).toEqual({ ok: false, error: "No running timer" });
  expect(await sessions()).toHaveLength(1);
  expect(await timer()).toBeUndefined();
});

it("keeps the timer when saving the session fails", async () => {
  await db.execute(sql.raw(`create function fail_session_insert() returns trigger language plpgsql as $$
    begin raise exception 'insert failed'; end $$`));
  await db.execute(sql.raw(`create trigger fail_session_insert before insert on immersion_sessions
    for each row when (new.user_id = '${uid}') execute function fail_session_insert()`));
  try {
    await expect(stopUserTimer(uid, "UTC", { durationSeconds: 3600 })).rejects.toThrow();
    expect(await timer()).toMatchObject({ label: "Frieren", startedAt: STARTED });
    expect(await sessions()).toHaveLength(0);
  } finally {
    await db.execute(sql.raw("drop trigger fail_session_insert on immersion_sessions"));
    await db.execute(sql.raw("drop function fail_session_insert()"));
  }
  // And it can still be stopped once the database recovers.
  expect((await stopUserTimer(uid, "UTC", { durationSeconds: 3600 })).ok).toBe(true);
  expect(await sessions()).toHaveLength(1);
});

it("keeps the timer when the day is already full", async () => {
  await db.insert(schema.immersionSessions).values({
    userId: uid,
    mediaType: "anime",
    startedAt: new Date("2026-01-10T00:00:00Z"),
    durationSeconds: 23 * 3600 + 30 * 60,
  });
  const res = await stopUserTimer(uid, "UTC", { durationSeconds: 3600 });
  expect(res.ok).toBe(false);
  if (!res.ok) expect(res.error).toMatch(/a day only has 24 hours/);
  expect(await timer()).toBeDefined();
  expect(await sessions()).toHaveLength(1);
});

it("discards a stop under 30 seconds without saving", async () => {
  const res = await stopUserTimer(uid, "UTC", { durationSeconds: 10 });
  expect(res).toEqual({ ok: true, data: { id: null, durationSeconds: 10 } });
  expect(await timer()).toBeUndefined();
  expect(await sessions()).toHaveLength(0);
});

it("saves the previous timer once when two starts race", async () => {
  // Use a running timer from an hour ago, so stopping it on its own makes a real session.
  await db.update(schema.activeTimers).set({ startedAt: new Date(Date.now() - 3_600_000) }).where(sql`user_id = ${uid}`);
  const results = await Promise.all([
    startUserTimer(uid, "UTC", { mediaType: "manga", label: "One" }),
    startUserTimer(uid, "UTC", { mediaType: "manga", label: "Two" }),
  ]);
  expect(results.every((r) => r.ok)).toBe(true);
  expect(await sessions()).toHaveLength(1);
  expect(await timer()).toMatchObject({ mediaType: "manga" });
});
