import { beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@/db";
import * as schema from "@/db/schema";
import { eloToScale, jlptBandForDifficulty, jitenToPriorElo, updatePairwiseElo } from "./difficulty-elo";
import { recordDifficultyComparison } from "./difficulty-queries";
import { migratedDb } from "./jiten-test-helpers";

let db: Db;
beforeAll(async () => {
  db = await migratedDb();
}, 30_000);

describe("difficulty Elo helpers", () => {
  it("maps Jiten 0-5 scores to 1000-2000 Elo and back", () => {
    expect(jitenToPriorElo(null)).toBe(1500);
    expect(jitenToPriorElo(0)).toBe(1000);
    expect(jitenToPriorElo(2.5)).toBe(1500);
    expect(jitenToPriorElo(5)).toBe(2000);
    expect(eloToScale(1500)).toBe(2.5);
    expect(eloToScale(1700)).toBe(3.5);
  });

  it("updates Elo symmetrically and maps JLPT bands", () => {
    const { nextA, nextB } = updatePairwiseElo(1500, 1500, -1, 0, 0);
    expect(nextA).toBeGreaterThan(1500);
    expect(nextB).toBeLessThan(1500);
    expect(nextA + nextB).toBe(3000);

    const draw = updatePairwiseElo(1600, 1400, 0, 10, 10);
    expect(draw.nextA).toBeLessThan(1600);
    expect(draw.nextB).toBeGreaterThan(1400);

    expect(jlptBandForDifficulty(1.2).jlpt).toBe("~N5–N4");
    expect(jlptBandForDifficulty(2.8).jlpt).toBe("~N3–N2");
    expect(jlptBandForDifficulty(4.3).jlpt).toBe("~N1+");
  });
});

describe("recordDifficultyComparison (PGlite)", () => {
  it("seeds from Jiten priors, canonicalizes order, and re-votes without double-counting", async () => {
    const [a] = await db
      .insert(schema.mediaItems)
      .values({
        type: "anime",
        title: "Easy Anime",
        source: "anilist",
        sourceId: "1",
        metadata: { jiten: { deckId: 1, parentDeckId: null, difficulty: 1.5, fetchedAt: "2026-01-01T00:00:00Z" } },
      })
      .returning();
    const [b] = await db
      .insert(schema.mediaItems)
      .values({
        type: "anime",
        title: "Hard Anime",
        source: "anilist",
        sourceId: "2",
        metadata: { jiten: { deckId: 2, parentDeckId: null, difficulty: 3.5, fetchedAt: "2026-01-01T00:00:00Z" } },
      })
      .returning();

    const first = await recordDifficultyComparison(db, "u1", b.id, a.id, "target_harder");
    expect(first.comparisons).toBe(1);
    expect(first.elo).toBeGreaterThan(1700);

    // Repeating the identical vote is a no-op
    const sameAgain = await recordDifficultyComparison(db, "u1", b.id, a.id, "target_harder");
    expect(sameAgain.comparisons).toBe(1);
    expect(sameAgain.elo).toBe(first.elo);

    // Re-voting to flip verdict replays from prior instead of incrementing comparison count
    const flipped = await recordDifficultyComparison(db, "u1", b.id, a.id, "other_harder");
    expect(flipped.comparisons).toBe(1);
    expect(flipped.elo).toBeLessThan(1700);
  });
});
