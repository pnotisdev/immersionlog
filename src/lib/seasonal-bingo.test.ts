import { beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@/db";
import * as schema from "@/db/schema";
import { getSeasonalBingo } from "./bingo-queries";
import { migratedDb } from "./jiten-test-helpers";
import { currentSeason, evaluateSeasonalBingo } from "./seasonal-bingo";

let db: Db;
beforeAll(async () => {
  db = await migratedDb();
}, 30_000);

describe("currentSeason", () => {
  it("maps dates across anime-style 3-month seasons including December -> Winter YYYY+1 and leap years", () => {
    const dec = currentSeason(new Date("2026-12-14T12:00:00Z"), "UTC");
    expect(dec.key).toBe("winter-2027");
    expect(dec.label).toBe("Winter 2027");
    expect(dec.fromKey).toBe("2026-12-01");
    expect(dec.toKey).toBe("2027-02-28");

    const jan = currentSeason(new Date("2027-01-15T12:00:00Z"), "UTC");
    expect(jan.key).toBe("winter-2027");
    expect(jan.fromKey).toBe("2026-12-01");
    expect(jan.toKey).toBe("2027-02-28");

    const leap = currentSeason(new Date("2028-02-10T12:00:00Z"), "UTC");
    expect(leap.key).toBe("winter-2028");
    expect(leap.toKey).toBe("2028-02-29");

    const spring = currentSeason(new Date("2027-04-02T12:00:00Z"), "UTC");
    expect(spring.key).toBe("spring-2027");
    expect(spring.fromKey).toBe("2027-03-01");
    expect(spring.toKey).toBe("2027-05-31");

    const summer = currentSeason(new Date("2027-07-20T12:00:00Z"), "UTC");
    expect(summer.key).toBe("summer-2027");
    expect(summer.fromKey).toBe("2027-06-01");
    expect(summer.toKey).toBe("2027-08-31");

    const fall = currentSeason(new Date("2027-10-10T12:00:00Z"), "UTC");
    expect(fall.key).toBe("fall-2027");
    expect(fall.fromKey).toBe("2027-09-01");
    expect(fall.toKey).toBe("2027-11-30");
  });
});

describe("evaluateSeasonalBingo", () => {
  it("evaluates 9 squares and counts winning bingo lines", () => {
    const season = currentSeason(new Date("2026-12-14T12:00:00Z"), "UTC");
    // Top row: finish_anime (0), listen_10h (1), finish_manga (2)
    const sessions = [
      {
        mediaType: "anime" as const,
        startedAt: new Date("2026-12-05T10:00:00Z"),
        durationSeconds: 36_000,
        amount: 20,
        amountUnit: "episodes" as const,
      },
      {
        mediaType: "visual_novel" as const,
        startedAt: new Date("2026-12-06T10:00:00Z"),
        durationSeconds: 18_000,
        amount: 100_000,
        amountUnit: "characters" as const,
      },
    ];
    const finished = [
      { title: "Frieren", type: "anime" as const },
      { title: "Yotsuba", type: "manga" as const },
    ];

    const res = evaluateSeasonalBingo(season, "UTC", sessions, finished);
    expect(res.completedCount).toBe(4); // 0, 1, 2, and chars_100k (3)
    expect(res.bingoLines).toBe(1);
    expect(res.winningCellIds).toEqual(["finish_anime", "listen_10h", "finish_manga"]);
  });

  it("queries real sessions and finished library items via PGlite", async () => {
    await db.insert(schema.user).values({
      id: "sb_u1",
      name: "BingoUser",
      email: "sb@example.com",
      username: "sb_user",
    });
    const [vn] = await db
      .insert(schema.mediaItems)
      .values({
        slug: "steins-gate-bingo",
        type: "visual_novel",
        title: "Steins;Gate",
        source: "vndb",
        sourceId: "v2002",
      })
      .returning();

    await db.insert(schema.libraryEntries).values({
      userId: "sb_u1",
      mediaItemId: vn.id,
      status: "finished",
      finishedAt: "2026-12-10",
      updatedAt: new Date("2026-12-10T10:00:00Z"),
    });

    // 7 consecutive days + >= 10h reading + >= 100k chars
    await db.insert(schema.immersionSessions).values(
      Array.from({ length: 7 }, (_, i) => ({
        userId: "sb_u1",
        mediaItemId: vn.id,
        mediaType: "visual_novel" as const,
        startedAt: new Date(`2026-12-0${i + 1}T12:00:00Z`),
        durationSeconds: 6000,
        amount: 20_000,
        amountUnit: "characters" as const,
      })),
    );

    const bingo = await getSeasonalBingo("sb_u1", "UTC", new Date("2026-12-14T12:00:00Z"), db);
    const byId = new Map(bingo.cells.map((c) => [c.id, c]));
    expect(byId.get("chars_100k")?.completed).toBe(true);
    expect(byId.get("streak_7d")?.completed).toBe(true);
    expect(byId.get("read_10h")?.completed).toBe(true);
    expect(byId.get("finish_vn_game")?.completed).toBe(true);
    // Middle row [3, 4, 5] is all completed!
    expect(bingo.bingoLines).toBeGreaterThanOrEqual(1);
    expect(bingo.winningCellIds).toContain("chars_100k");
  });
});
