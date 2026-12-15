import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import type { Db } from "@/db";
import * as schema from "@/db/schema";
import { backfillUserLibraryHours } from "./backfill-import-hours";
import {
  estimateImportedDuration,
  IMPORTED_SESSION_NOTE,
  parseAniListFuzzyDate,
  parseIsoDateString,
  parseMalDateString,
  resolveImportSessionDate,
} from "./import-hours";
import { migratedDb } from "./jiten-test-helpers";

describe("estimateImportedDuration", () => {
  it("estimates anime from episodeMinutes, movie fallback, TV default 24m, and repeats", () => {
    expect(
      estimateImportedDuration({
        mediaType: "anime",
        status: "finished",
        progress: 12,
        progressUnit: "episodes",
        totalAmount: 12,
        totalUnit: "episodes",
        metadata: { episodeMinutes: 23, format: "TV" },
      }),
    ).toEqual({ durationSeconds: 12 * 23 * 60, amount: 12, amountUnit: "episodes" });

    expect(
      estimateImportedDuration({
        mediaType: "anime",
        status: "finished",
        progress: 12,
        progressUnit: "episodes",
        totalAmount: 12,
        totalUnit: "episodes",
        metadata: { episodeMinutes: 24, format: "TV" },
        repeat: 2,
      }),
    ).toEqual({ durationSeconds: 36 * 24 * 60, amount: 36, amountUnit: "episodes" });

    expect(
      estimateImportedDuration({
        mediaType: "anime",
        status: "finished",
        progress: 0,
        progressUnit: "episodes",
        totalAmount: 1,
        totalUnit: "episodes",
        metadata: { format: "MOVIE" },
      }),
    ).toEqual({ durationSeconds: 90 * 60, amount: 1, amountUnit: "episodes" });

    expect(
      estimateImportedDuration({
        mediaType: "anime",
        status: "finished",
        progress: 24,
        progressUnit: "episodes",
        totalAmount: 24,
        totalUnit: "episodes",
        metadata: null,
      }),
    ).toEqual({ durationSeconds: 24 * 24 * 60, amount: 24, amountUnit: "episodes" });
  });

  it("skips planning entries and zero-progress unfinished entries", () => {
    expect(
      estimateImportedDuration({
        mediaType: "anime",
        status: "planning",
        progress: 12,
        progressUnit: "episodes",
        totalAmount: 12,
        totalUnit: "episodes",
        metadata: null,
      }),
    ).toBeNull();

    expect(
      estimateImportedDuration({
        mediaType: "anime",
        status: "active",
        progress: 0,
        progressUnit: "episodes",
        totalAmount: 12,
        totalUnit: "episodes",
        metadata: null,
      }),
    ).toBeNull();
  });

  it("estimates visual novels from lengthMinutes or Jiten chars without emitting character amounts", () => {
    expect(
      estimateImportedDuration({
        mediaType: "visual_novel",
        status: "finished",
        progress: 0,
        progressUnit: "characters",
        totalAmount: null,
        totalUnit: null,
        metadata: { lengthMinutes: 1800 },
      }),
    ).toEqual({ durationSeconds: 1800 * 60, amount: null, amountUnit: null });

    expect(
      estimateImportedDuration({
        mediaType: "visual_novel",
        status: "finished",
        progress: 0,
        progressUnit: "characters",
        totalAmount: null,
        totalUnit: null,
        metadata: { jiten: { characterCount: 100_000 } },
      }),
    ).toEqual({ durationSeconds: 10 * 3600, amount: null, amountUnit: null });
  });

  it("estimates manga, light novels, and books and clamps at 500h", () => {
    expect(
      estimateImportedDuration({
        mediaType: "manga",
        status: "active",
        progress: 5,
        progressUnit: "volumes",
        totalAmount: 10,
        totalUnit: "volumes",
        metadata: null,
      }),
    ).toEqual({ durationSeconds: 5 * 45 * 60, amount: 5, amountUnit: "volumes" });

    expect(
      estimateImportedDuration({
        mediaType: "manga",
        status: "finished",
        progress: 10,
        progressUnit: "chapters",
        totalAmount: 10,
        totalUnit: "chapters",
        metadata: { jiten: { characterCount: 50_000 } },
      }),
    ).toEqual({ durationSeconds: 5 * 3600, amount: 10, amountUnit: "chapters" });

    expect(
      estimateImportedDuration({
        mediaType: "light_novel",
        status: "finished",
        progress: 3,
        progressUnit: "volumes",
        totalAmount: 3,
        totalUnit: "volumes",
        metadata: null,
      }),
    ).toEqual({ durationSeconds: 12 * 3600, amount: 3, amountUnit: "volumes" });

    expect(
      estimateImportedDuration({
        mediaType: "book",
        status: "active",
        progress: 120,
        progressUnit: "pages",
        totalAmount: 300,
        totalUnit: "pages",
        metadata: null,
      }),
    ).toEqual({ durationSeconds: 240 * 60, amount: 120, amountUnit: "pages" });

    expect(
      estimateImportedDuration({
        mediaType: "anime",
        status: "finished",
        progress: 2000,
        progressUnit: "episodes",
        totalAmount: 2000,
        totalUnit: "episodes",
        metadata: { episodeMinutes: 30 },
      }),
    ).toEqual({ durationSeconds: 500 * 3600, amount: 2000, amountUnit: "episodes" });
  });
});

describe("date parsing and historical placement", () => {
  it("parses AniList fuzzy dates, ISO dates, and MAL XML / JSON dates", () => {
    expect(parseIsoDateString("2024-03-15")).toBe("2024-03-15");
    expect(parseIsoDateString("0000-00-00")).toBeNull();
    expect(parseAniListFuzzyDate({ year: 2023, month: null, day: null })).toBe("2023-01-01");
    expect(parseAniListFuzzyDate({ year: 2023, month: 2, day: 30 })).toBe("2023-02-28");
    expect(parseMalDateString("2022-11-05")).toBe("2022-11-05");
    expect(parseMalDateString("04-12-23")).toBe("2023-04-12");
    expect(parseMalDateString("11-09-98")).toBe("1998-11-09");
    expect(parseMalDateString("00-00-00")).toBeNull();
  });

  it("clamps dates from today to yesterday and places dateless entries 400 days before fallbackAnchor", () => {
    const now = new Date("2026-12-15T18:00:00Z");
    const anchor = new Date("2026-12-01T00:00:00Z");

    expect(resolveImportSessionDate({ finishedAt: "2024-05-01", fallbackAnchor: anchor, now }).toISOString()).toBe("2024-05-01T12:00:00.000Z");
    expect(resolveImportSessionDate({ finishedAt: "2026-12-15", fallbackAnchor: anchor, now }).toISOString()).toBe("2026-12-14T12:00:00.000Z");

    const fallback = resolveImportSessionDate({ fallbackAnchor: anchor, now });
    expect(Math.round((anchor.getTime() - fallback.getTime()) / 86_400_000)).toBe(400);
  });
});

describe("backfillUserLibraryHours", () => {
  let db: Db;

  beforeAll(async () => {
    db = await migratedDb();
  }, 60_000);

  it("logs estimated sessions for unlogged finished/active titles, skips planning and existing sessions, and is idempotent", async () => {
    await db.insert(schema.user).values({
      id: "flax",
      name: "Flax",
      email: "flax@example.com",
      username: "flax",
      createdAt: new Date("2026-11-01T00:00:00Z"),
    });

    const [a1, a2, a3, a4] = await db
      .insert(schema.mediaItems)
      .values([
        { type: "anime", title: "K-On!", source: "anilist", sourceId: "5680", totalAmount: 13, totalUnit: "episodes", metadata: { episodeMinutes: 24 } },
        { type: "anime", title: "Already Logged", source: "anilist", sourceId: "9999", totalAmount: 12, totalUnit: "episodes", metadata: { episodeMinutes: 24 } },
        { type: "anime", title: "Planned Show", source: "anilist", sourceId: "8888", totalAmount: 24, totalUnit: "episodes" },
        { type: "manga", title: "Yotsuba", source: "anilist", sourceId: "30104", totalAmount: 100, totalUnit: "chapters" },
      ])
      .returning({ id: schema.mediaItems.id });

    await db.insert(schema.libraryEntries).values([
      { userId: "flax", mediaItemId: a1.id, status: "finished", progress: 13, progressUnit: "episodes", finishedAt: "2025-02-10" },
      { userId: "flax", mediaItemId: a2.id, status: "finished", progress: 12, progressUnit: "episodes" },
      { userId: "flax", mediaItemId: a3.id, status: "planning", progress: 0, progressUnit: "episodes" },
      { userId: "flax", mediaItemId: a4.id, status: "active", progress: 10, progressUnit: "chapters" },
    ]);

    // Existing manual session on a2 should prevent backfill from double-counting it.
    await db.insert(schema.immersionSessions).values({
      userId: "flax",
      mediaItemId: a2.id,
      mediaType: "anime",
      startedAt: new Date("2026-12-01T10:00:00Z"),
      durationSeconds: 1740,
    });

    const dry = await backfillUserLibraryHours(db, "flax", { dryRun: true, now: new Date("2026-12-15T12:00:00Z") });
    expect(dry.sessionsLogged).toBe(2);
    expect(dry.secondsLogged).toBe(13 * 24 * 60 + 10 * 8 * 60);

    const first = await backfillUserLibraryHours(db, "flax", { now: new Date("2026-12-15T12:00:00Z") });
    expect(first).toEqual({ sessionsLogged: 2, secondsLogged: 13 * 24 * 60 + 10 * 8 * 60, titlesChecked: 3 });

    const sessions = await db.select().from(schema.immersionSessions).where(eq(schema.immersionSessions.userId, "flax"));
    expect(sessions).toHaveLength(3);
    const kon = sessions.find((s) => s.mediaItemId === a1.id)!;
    expect(kon.startedAt.toISOString()).toBe("2025-02-10T12:00:00.000Z");
    expect(kon.notes).toBe(IMPORTED_SESSION_NOTE);

    // Second run adds nothing.
    const second = await backfillUserLibraryHours(db, "flax");
    expect(second.sessionsLogged).toBe(0);
    expect(second.secondsLogged).toBe(0);
  });
});
