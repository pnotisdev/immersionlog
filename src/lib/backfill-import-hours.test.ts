import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import type { Db } from "@/db";
import * as schema from "@/db/schema";
import { backfillUserLibraryHours, redateImportedSessions } from "./backfill-import-hours";
import { IMPORTED_SESSION_NOTE, withoutImportStamp } from "./import-hours";
import { migratedDb } from "./jiten-test-helpers";

const day = (d: Date) => d.toISOString().slice(0, 10);

describe("withoutImportStamp", () => {
  const createdAt = new Date("2026-12-14T15:00:00Z");
  it("drops dates equal to the day the entry was made and keeps real ones", () => {
    expect(withoutImportStamp({ startedAt: "2026-12-14", finishedAt: "2026-12-14", createdAt })).toEqual({ startedAt: null, finishedAt: null });
    expect(withoutImportStamp({ startedAt: "2026-12-14", finishedAt: "2026-12-20", createdAt })).toEqual({ startedAt: null, finishedAt: "2026-12-20" });
    expect(withoutImportStamp({ startedAt: "2025-03-01", finishedAt: "2026-12-13", createdAt })).toEqual({ startedAt: "2025-03-01", finishedAt: "2026-12-13" });
  });
  it("covers an import that ran past midnight", () => {
    expect(withoutImportStamp({ startedAt: null, finishedAt: "2026-12-14", createdAt: new Date("2026-12-15T00:03:00Z") }).finishedAt).toBeNull();
  });
});

describe("backfill and redate", () => {
  let db: Db;
  const imported = new Date("2026-12-14T15:00:00Z");
  const now = new Date("2026-12-15T20:00:00Z");
  const joined = new Date("2025-11-20T00:00:00Z");
  const old = "2024-10-16"; // 400 days before joining
  const sessions = async () =>
    Object.fromEntries(
      (await db.select({ title: schema.mediaItems.title, at: schema.immersionSessions.startedAt, s: schema.immersionSessions.durationSeconds }).from(schema.immersionSessions).innerJoin(schema.mediaItems, eq(schema.mediaItems.id, schema.immersionSessions.mediaItemId))).map((r) => [r.title, day(r.at)]),
    );

  beforeAll(async () => {
    db = await migratedDb();
    await db.update(schema.user).set({ createdAt: joined }).where(eq(schema.user.id, "u1"));
    const items = await db
      .insert(schema.mediaItems)
      .values(["Stamped", "Real", "Moved"].map((title, i) => ({ type: "anime" as const, title, source: "anilist" as const, sourceId: String(i), totalAmount: 12, totalUnit: "episodes" as const })))
      .returning({ id: schema.mediaItems.id });
    const entry = (i: number, d: string) => ({ userId: "u1", mediaItemId: items[i].id, status: "finished" as const, progress: 12, startedAt: d, finishedAt: d, createdAt: imported });
    await db.insert(schema.libraryEntries).values([entry(0, "2026-12-14"), entry(1, "2026-05-02"), entry(2, "2026-12-14")]);
  }, 60_000);

  it("keeps import-day stamps out of recent history", async () => {
    expect(await backfillUserLibraryHours(db, "u1", { now })).toMatchObject({ sessionsLogged: 3 });
    expect(await sessions()).toEqual({ Stamped: old, Real: "2026-05-02", Moved: old });
  });

  it("moves only estimated sessions still on the stamp, keeps the hours, and does it once", async () => {
    // What the first version of the backfill left, plus one the member has since moved by hand.
    const rows = await db.select().from(schema.immersionSessions).innerJoin(schema.mediaItems, eq(schema.mediaItems.id, schema.immersionSessions.mediaItemId));
    const set = (title: string, at: string) => db.update(schema.immersionSessions).set({ startedAt: new Date(at), createdAt: now }).where(eq(schema.immersionSessions.id, rows.find((r) => r.media_items.title === title)!.immersion_sessions.id));
    await set("Stamped", "2026-12-14T12:00:00Z");
    await set("Moved", "2026-12-01T09:00:00Z");
    await db.insert(schema.immersionSessions).values({ userId: "u1", mediaItemId: rows[0].media_items.id, mediaType: "anime", startedAt: new Date("2026-12-14T12:00:00Z"), durationSeconds: 60, notes: "My own" });

    const dry = await redateImportedSessions(db, "u1", { dryRun: true });
    expect(dry).toMatchObject({ moved: 1, byDay: [{ from: "2026-12-14", to: old, sessions: 1, seconds: 12 * 24 * 60 }] });
    const total = async () => (await db.select().from(schema.immersionSessions)).reduce((a, r) => a + r.durationSeconds, 0);
    const before = await total();
    expect(await redateImportedSessions(db, "u1")).toEqual(dry);
    expect(await total()).toBe(before);
    expect(await redateImportedSessions(db, "u1")).toMatchObject({ moved: 0 });
    const after = await db.select().from(schema.immersionSessions);
    expect(after.filter((r) => r.notes === IMPORTED_SESSION_NOTE).map((r) => day(r.startedAt)).sort()).toEqual([old, "2026-05-02", "2026-12-01"]);
    expect(after.find((r) => r.notes === "My own")!.startedAt.toISOString()).toBe("2026-12-14T12:00:00.000Z");
  });
});
