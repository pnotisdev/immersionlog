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
