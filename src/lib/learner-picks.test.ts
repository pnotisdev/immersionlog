import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/db";
import * as schema from "@/db/schema";
import { migratedDb } from "./jiten-test-helpers";

vi.mock("@/lib/cache-store", () => ({ cacheGet: vi.fn(async () => undefined), cacheSet: vi.fn(async () => undefined) }));
vi.mock("@/lib/sources/vndb", () => ({ allAgesVns: vi.fn() }));

const { allAgesVns } = await import("@/lib/sources/vndb");
const { challengePicks, getLearnerProfile, getTitleComparison, goodFirstAnime, shortReads, similarDifficulty, tagOverlap } = await import("./learner-picks");

type DeckInsert = typeof schema.jitenDecks.$inferInsert;
let db: Db;
let nextId = 1;

function deck(over: Partial<DeckInsert> = {}): DeckInsert {
  const id = over.deckId ?? nextId++;
  return {
    deckId: id,
    mediaType: 1,
    originalTitle: `作品${id}`,
    englishTitle: `Title ${id}`,
    coverUrl: "https://cdn.jiten.moe/cover.jpg",
    difficultyRaw: 1.5,
    speechSpeed: 280,
    characterCount: 20_000,
    externalRating: 80,
    tags: [],
    relationships: [],
    genres: [],
    ...over,
  };
}

async function insert(...decks: DeckInsert[]) {
  await db.insert(schema.jitenDecks).values(decks);
  return decks;
}

const ids = (picks: { deckId: number }[]) => picks.map((p) => p.deckId);

beforeAll(async () => {
  db = await migratedDb();
}, 60_000);

beforeEach(() => vi.mocked(allAgesVns).mockReset());

describe("goodFirstAnime", () => {
  it("keeps easy, slow, well-rated first entries and drops adult, translated, sequel, recap and owned decks", async () => {
    const [good, better, hard, fast, adult, nudity, translated, sequel, recap, owned, noCover] = await insert(
      deck({ externalRating: 75 }),
      deck({ externalRating: 90 }),
      deck({ difficultyRaw: 2.9 }),
      deck({ speechSpeed: 400 }),
      deck({ genres: [18] }),
      deck({ tags: [{ tagId: 1, name: "Nudity", percentage: 20 }] }),
      deck({ tags: [{ tagId: 2, name: "Not Originally JP", percentage: 100 }] }),
      deck({ relationships: [{ targetDeckId: 1, relationshipType: 1, isInverse: false }] }),
      deck({ originalTitle: "作品 総集編" }),
      deck(),
      deck({ coverUrl: null }),
    );
    const picks = await goodFirstAnime(new Set([owned.deckId]), db);
    expect(ids(picks)).toEqual([better.deckId, good.deckId]);
    for (const d of [hard, fast, adult, nudity, translated, sequel, recap, owned, noCover]) expect(ids(picks)).not.toContain(d.deckId);
  });

  it("adds the AniList entry Jiten links to, and falls back to the Jiten deck", async () => {
    const [linked, bare] = await insert(deck({ externalRating: 99 }), deck({ externalRating: 98 }));
    await db.insert(schema.jitenDeckLinks).values({ deckId: linked.deckId, linkType: 1, source: "anilist", sourceId: "12345", url: "https://anilist.co/anime/12345" });
    const picks = await goodFirstAnime(new Set(), db);
    expect(picks.find((p) => p.deckId === linked.deckId)?.result).toMatchObject({ source: "anilist", sourceId: "12345", mediaType: "anime" });
    expect(picks.find((p) => p.deckId === bare.deckId)?.result).toMatchObject({ source: "jiten", sourceId: String(bare.deckId) });
  });
});

describe("shortReads", () => {
  it("only shows VNs VNDB confirms as all-ages, and none when VNDB can't be reached", async () => {
    const [novel, safeVn, adultVn] = await insert(
      deck({ mediaType: 4, characterCount: 30_000, externalRating: 70 }),
      deck({ mediaType: 7, characterCount: 30_000, externalRating: 80 }),
      deck({ mediaType: 7, characterCount: 30_000, externalRating: 85 }),
    );
    const tooLong = (await insert(deck({ mediaType: 4, characterCount: 80_000, externalRating: 90 })))[0];
    await db.insert(schema.jitenDeckLinks).values([
      { deckId: novel.deckId, linkType: 1, source: "anilist", sourceId: "1", url: "https://anilist.co/manga/1" },
      { deckId: tooLong.deckId, linkType: 1, source: "anilist", sourceId: "2", url: "https://anilist.co/manga/2" },
      { deckId: safeVn.deckId, linkType: 1, source: "vndb", sourceId: "v1", url: "https://vndb.org/v1" },
      { deckId: adultVn.deckId, linkType: 1, source: "vndb", sourceId: "v2", url: "https://vndb.org/v2" },
    ]);

    vi.mocked(allAgesVns).mockResolvedValue(new Set(["v1"]));
    expect(ids(await shortReads(new Set(), db))).toEqual([safeVn.deckId, novel.deckId]);

    // Once: a persistent throwing mock fails the test in Vitest 5 even when the code catches it.
    vi.mocked(allAgesVns).mockImplementationOnce(async () => {
      throw new Error("offline");
    });
    expect(ids(await shortReads(new Set(), db))).toEqual([novel.deckId]);
  });
});

describe("similarDifficulty", () => {
  it("ranks same-type decks within a quarter point by shared tags, skipping related and tagless ones", async () => {
    const sports = { tagId: 10, name: "Sports", percentage: 100 };
    const school = { tagId: 11, name: "School", percentage: 80 };
    const [anchor] = await insert(deck({ mediaType: 9, difficultyRaw: 2.0, tags: [sports, school] }));
    const [alike, lessAlike, tagless, tooHard, sequel] = await insert(
      deck({ mediaType: 9, difficultyRaw: 2.1, externalRating: 70, tags: [{ ...sports, percentage: 90 }] }),
      deck({ mediaType: 9, difficultyRaw: 1.9, externalRating: 95, tags: [{ ...school, percentage: 50 }] }),
      deck({ mediaType: 9, difficultyRaw: 2.0, externalRating: 99 }),
      deck({ mediaType: 9, difficultyRaw: 2.5, tags: [sports, school] }),
      deck({ mediaType: 9, difficultyRaw: 2.0, tags: [sports, school], relationships: [{ targetDeckId: anchor.deckId, relationshipType: 6, isInverse: false }] }),
    );
    const row = { ...anchor, romajiTitle: null, releaseDate: null } as Parameters<typeof similarDifficulty>[0];
    const picks = await similarDifficulty(row, new Set(), db);
    expect(ids(picks)).toEqual([alike.deckId, lessAlike.deckId]);
    for (const d of [tagless, tooHard, sequel]) expect(ids(picks)).not.toContain(d.deckId);
  });

  it("weighs a shared tag by the smaller of its two percentages", () => {
    expect(tagOverlap([{ tagId: 1, name: "A", percentage: 40 }], [{ tagId: 1, name: "A", percentage: 90 }])).toBeCloseTo(0.4);
    expect(tagOverlap([{ tagId: 1, name: "A", percentage: 40 }], null)).toBe(0);
  });
});

describe("getTitleComparison", () => {
  // Sixty dramas: difficulty 1.00 … 3.95, speech 200 … 377 mora/min, rated too low for any shelf.
  let pool: DeckInsert[];
  beforeAll(async () => {
    pool = await insert(...Array.from({ length: 60 }, (_, i) => deck({ mediaType: 2, difficultyRaw: 1 + i * 0.05, speechSpeed: 200 + i * 3, externalRating: 10 })));
  });

  it("places a title among others of its Jiten type", async () => {
    const c = await getTitleComparison({ deckId: pool[9].deckId, parentDeckId: null, difficulty: 1.475, speechSpeed: 230, fetchedAt: "" }, "series", db);
    // 50 of 60 are harder (1.50 and up); 49 speak faster (233 and up).
    expect(c).toMatchObject({ jitenType: 2, typePlural: "dramas", easierThan: 83, slowerThan: 82 });
  });

  it("suggests easier titles that share its tags", async () => {
    const school = { tagId: 11, name: "School", percentage: 90 };
    const [target] = await insert(deck({ mediaType: 2, difficultyRaw: 2.5, tags: [school], externalRating: 10 }));
    const [easier, barelyEasier, related] = await insert(
      deck({ mediaType: 2, difficultyRaw: 1.8, tags: [school], externalRating: 70 }),
      deck({ mediaType: 2, difficultyRaw: 2.4, tags: [school], externalRating: 70 }),
      deck({ mediaType: 2, difficultyRaw: 1.8, tags: [school], externalRating: 70, relationships: [{ targetDeckId: target.deckId, relationshipType: 5, isInverse: false }] }),
    );
    const c = await getTitleComparison({ deckId: target.deckId, parentDeckId: null, difficulty: 2.5, fetchedAt: "" }, "series", db);
    expect(ids(c!.easier)).toEqual([easier.deckId]);
    expect(ids(c!.easier)).not.toContain(barelyEasier.deckId);
    expect(ids(c!.easier)).not.toContain(related.deckId);
  });

  it("leaves percentages out when the pool is small", async () => {
    const [vn] = await insert(deck({ mediaType: 6, difficultyRaw: 2 }));
    const c = await getTitleComparison({ deckId: vn.deckId, parentDeckId: null, difficulty: 2, fetchedAt: "" }, "game", db);
    expect(c).toMatchObject({ easierThan: null, slowerThan: null });
  });
});

describe("getLearnerProfile", () => {
  it("estimates a level from finished titles and knows what's already in the library", async () => {
    const [a, b, c, linked] = await insert(deck({ mediaType: 10 }), deck({ mediaType: 10 }), deck({ mediaType: 10 }), deck({ mediaType: 10 }));
    await db.insert(schema.jitenDeckLinks).values({ deckId: linked.deckId, linkType: 1, source: "anilist", sourceId: "555", url: "https://anilist.co/anime/555" });
    const items = await db
      .insert(schema.mediaItems)
      .values([
        { type: "anime", title: "Easy one", source: "jiten", sourceId: String(a.deckId), metadata: { jiten: { deckId: a.deckId, parentDeckId: null, difficulty: 1, fetchedAt: "" } } },
        { type: "anime", title: "Middle one", source: "jiten", sourceId: String(b.deckId), metadata: { jiten: { deckId: b.deckId, parentDeckId: null, difficulty: 2, fetchedAt: "" } } },
        { type: "anime", title: "Latest one", source: "jiten", sourceId: String(c.deckId), metadata: { jiten: { deckId: c.deckId, parentDeckId: null, difficulty: 3, fetchedAt: "" } } },
        { type: "manga", title: "On AniList", source: "anilist", sourceId: "555" },
      ])
      .returning();
    await db.insert(schema.libraryEntries).values([
      { userId: "u1", mediaItemId: items[0].id, status: "finished", finishedAt: "2026-01-01" },
      { userId: "u1", mediaItemId: items[1].id, status: "finished", finishedAt: "2026-02-01" },
      { userId: "u1", mediaItemId: items[2].id, status: "finished", finishedAt: "2026-03-01" },
      { userId: "u1", mediaItemId: items[3].id, status: "active" },
    ]);

    const profile = await getLearnerProfile("u1", db);
    expect(profile).toMatchObject({ level: 2, levelBasis: 3, jitenTypes: [1, 9] });
    expect([...profile.owned].sort((x, y) => x - y)).toEqual([a.deckId, b.deckId, c.deckId, linked.deckId]);
    expect(profile.anchor?.title).toBe("Latest one");

    // Challenge picks sit 0.2–0.7 above the level, in their types.
    const [justRight, tooEasy] = await insert(deck({ difficultyRaw: 2.5, externalRating: 97 }), deck({ difficultyRaw: 2.1, externalRating: 97 }));
    const picks = await challengePicks(profile, db);
    expect(ids(picks)).toContain(justRight.deckId);
    expect(ids(picks)).not.toContain(tooEasy.deckId);
  });
});
