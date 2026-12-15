import { beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@/db";
import * as schema from "@/db/schema";
import { isRestrictedCover } from "./adult-cover";
import { type CatalogViewer, catalogByKeys, searchCatalog } from "./discover-catalog";
import type { CatalogFilters, CatalogMedium } from "./discover-filters";
import { buildLadder } from "./discover-ladder";
import { migratedDb } from "./jiten-test-helpers";

type Deck = typeof schema.jitenDecks.$inferInsert;
type Vn = typeof schema.vndbVns.$inferInsert;

const deck = (deckId: number, over: Partial<Deck> = {}): Deck => ({
  deckId,
  mediaType: 1,
  originalTitle: `作品${deckId}`,
  englishTitle: `Title ${deckId}`,
  searchText: `作品${deckId}\ntitle${deckId}`,
  coverUrl: `https://cdn.jiten.moe/${deckId}/cover.jpg`,
  difficultyRaw: 2,
  characterCount: 50_000,
  externalRating: 75,
  popularityRank: deckId,
  tags: [],
  genres: [],
  relationships: [],
  ...over,
});
const t = (name: string, percentage = 80) => ({ tagId: name.length, name, percentage });
const vn = (vndbId: string, over: Partial<Vn> = {}): Vn => ({
  vndbId,
  title: `VN ${vndbId}`,
  olang: "ja",
  coverUrl: `https://t.vndb.org/${vndbId}.jpg`,
  isAdult: false,
  hasAllAgesRelease: true,
  rating: 80,
  votecount: 500,
  searchText: `vn${vndbId}`,
  ...over,
});
const vt = (name: string, category: "cont" | "tech" | "ero" = "cont", spoiler = 0) => ({ id: name, name, category, rating: 2.5, spoiler });
const vndbLink = (deckId: number, id: string) => ({ deckId, linkType: 2, source: "vndb", sourceId: id, url: `https://vndb.org/${id}` });

const SAFE: CatalogViewer = { mode: "safe" };
const SHOW: CatalogViewer = { mode: "show" };

let db: Db;
const keys = async (medium: CatalogMedium, f: Partial<CatalogFilters> = {}, viewer = SAFE) => (await searchCatalog(medium, { sort: "popular", ...f }, viewer, {}, db)).items.map((i) => i.key);
const sorted = async (...args: Parameters<typeof keys>) => (await keys(...args)).sort();

beforeAll(async () => {
  db = await migratedDb();
  await db.insert(schema.jitenDecks).values([
    // Anime
    deck(1, { difficultyRaw: 1.2, speechSpeed: 260, childrenDeckCount: 12, tags: [t("School"), t("Comedy", 10)], genres: [14], releaseDate: "2026-10-05", dialoguePercentage: 90 }),
    deck(2, { difficultyRaw: 2.4, speechSpeed: 320, childrenDeckCount: 26, tags: [t("School"), t("Gore")], releaseDate: "2020-04-05" }),
    deck(3, { difficultyRaw: 3.5, speechSpeed: 0, childrenDeckCount: 0, releaseDate: "2016-08-26", tags: [t("Comedy")] }),
    deck(4, { difficultyRaw: 1.4, relationships: [{ targetDeckId: 1, relationshipType: 1, isInverse: false }], tags: [t("School")] }),
    deck(5, { genres: [18], difficultyRaw: 1.5 }),
    deck(6, { parentDeckId: 1, originalTitle: "Episode 1", searchText: null }),
    // Visual novels: 20 all-ages, 21 18+ with a safe cover, 22 18+ explicit, 23 not mirrored, 24 no VNDB link
    deck(20, { mediaType: 7, characterCount: 100_000 }),
    deck(21, { mediaType: 7, characterCount: 500_000 }),
    deck(22, { mediaType: 7 }),
    deck(23, { mediaType: 7 }),
    deck(24, { mediaType: 7 }),
    // Light and web novels, manga
    deck(40, { mediaType: 4 }),
    deck(41, { mediaType: 8 }),
    deck(90, { mediaType: 9, childrenDeckCount: 4, tags: [t("Shounen")] }),
    deck(91, { mediaType: 9, childrenDeckCount: 20, tags: [t("Seinen")] }),
  ]);
  await db.insert(schema.jitenDeckLinks).values([
    ...[20, 21, 22, 23].map((id) => vndbLink(id, `v${id}`)),
    { deckId: 1, linkType: 4, source: "anilist", sourceId: "101", url: "https://anilist.co/anime/101" },
    { deckId: 91, linkType: 4, source: "anilist", sourceId: "191", url: "https://anilist.co/manga/191" },
  ]);
  await db.insert(schema.vndbVns).values([
    vn("v20", { voicedLevel: 4, platforms: ["win", "swi"], tags: [vt("ADV", "tech"), vt("Amnesia", "cont", 2)], votecount: 100 }),
    vn("v21", { isAdult: true, voicedLevel: 3, votecount: 3000, tags: [vt("Late Sexual Content", "ero")] }),
    vn("v22", { isAdult: true, explicitCover: true, votecount: 200 }),
    // In VNDB only
    vn("v30", { lengthBucket: 2, lengthMinutes: 240, isFreeware: true, votecount: 50, tags: [vt("Kinetic Novel", "tech")] }),
    vn("v31", { lengthBucket: 5, votecount: 20, relations: [{ id: "v30", title: "VN v30", relation: "preq", official: true }] }),
    vn("v32", { olang: "en", votecount: 9000 }),
    vn("v33", { explicitCover: true, votecount: 10 }),
  ]);
  await db.insert(schema.mediaItems).values([
    { id: "00000000-0000-4000-8000-000000000001", type: "anime", title: "Title 1", source: "anilist", sourceId: "101", metadata: { jiten: { deckId: 1, parentDeckId: null } } },
    { id: "00000000-0000-4000-8000-000000000002", type: "anime", title: "Title 3", source: "jiten", sourceId: "3" },
    { id: "00000000-0000-4000-8000-000000000003", type: "manga", title: "Title 91", source: "anilist", sourceId: "191", metadata: { status: "FINISHED" } },
  ]);
  await db.insert(schema.user).values([
    { id: "u2", name: "Two", email: "2@example.com" },
    { id: "hidden", name: "Private", email: "3@example.com", publicProfile: false },
  ]);
  const at = new Date("2026-12-01T00:00:00Z");
  const session = (userId: string, n: number) => ({ userId, mediaItemId: `00000000-0000-4000-8000-00000000000${n}`, mediaType: "anime" as const, startedAt: at, durationSeconds: 60 });
  await db.insert(schema.immersionSessions).values([session("u1", 2), session("u1", 2), session("u2", 2), session("u1", 1), session("hidden", 1)]);
  await db.insert(schema.mediaDifficultyVotes).values([
    { userId: "u1", mediaItemId: "00000000-0000-4000-8000-000000000002", value: 4 },
    { userId: "u2", mediaItemId: "00000000-0000-4000-8000-000000000002", value: 5 },
  ]);
}, 60_000);

describe("adult content", () => {
  it("never gives a safe viewer an 18+, unverified or explicitly covered VN, whatever the filter says", async () => {
    for (const nsfw of ["safe", "all", "nsfw_only"] as const) {
      expect(await sorted("visual_novel", { nsfw })).toEqual(["deck:20", "vndb:v30"]);
      expect(await keys("anime", { nsfw })).not.toContain("deck:5");
    }
  });

  it("shows opted-in viewers what they ask for, with the right cover marks", async () => {
    expect(await sorted("visual_novel", { nsfw: "safe" }, SHOW)).toEqual(["deck:20", "vndb:v30"]);
    expect(await sorted("visual_novel", { nsfw: "nsfw_only" }, { mode: "blur" })).toEqual(["deck:21", "deck:22"]);
    const { items } = await searchCatalog("visual_novel", { nsfw: "all" }, SHOW, {}, db);
    const cover = (key: string) => items.find((i) => i.key === key)!.result.coverUrl!;
    expect(cover("deck:21")).toMatch(/#r18$/);
    expect(cover("deck:22")).toMatch(/#adult$/);
    expect(isRestrictedCover(cover("deck:20"))).toBe(false);
    expect(await keys("anime", { nsfw: "all" }, SHOW)).toContain("deck:5");
  });

  it("matches ero tags only for viewers who allow them", async () => {
    expect(await keys("visual_novel", { tags: ["Late Sexual Content"], nsfw: "all" })).toEqual([]);
    expect(await keys("visual_novel", { tags: ["Late Sexual Content"], nsfw: "all" }, SHOW)).toEqual(["deck:21"]);
  });

  it("doesn't let a safe viewer fetch one by key either", async () => {
    expect((await catalogByKeys("visual_novel", ["deck:20", "deck:21", "vndb:v33"], SAFE, db)).map((i) => i.key)).toEqual(["deck:20"]);
    expect((await catalogByKeys("visual_novel", ["deck:21", "deck:20"], SHOW, db)).map((i) => i.key)).toEqual(["deck:21", "deck:20"]);
  });
});

describe("filters", () => {
  it("only lists top-level decks, and hides sequels until asked", async () => {
    expect(await sorted("anime")).toEqual(["deck:1", "deck:2", "deck:3"]);
    expect(await sorted("anime", { includeSequels: true })).toEqual(["deck:1", "deck:2", "deck:3", "deck:4"]);
    expect(await sorted("visual_novel", { includeSequels: true })).toEqual(["deck:20", "vndb:v30", "vndb:v31"]);
  });

  it("filters by difficulty, presets included, and around the learner's level", async () => {
    expect(await keys("anime", { maxDiff: 1.8 })).toEqual(["deck:1"]);
    expect(await keys("anime", { minDiff: 2, maxDiff: 3 })).toEqual(["deck:2"]);
    expect(await keys("anime", { aroundLevel: true }, { ...SAFE, level: 3.2 })).toEqual(["deck:3"]);
    // Without a level there's nothing to be around.
    expect(await keys("anime", { aroundLevel: true })).toHaveLength(3);
  });

  it("needs every included tag at 40% or more, counts genres, and drops excluded ones", async () => {
    expect(await sorted("anime", { tags: ["school"] })).toEqual(["deck:1", "deck:2"]);
    expect(await keys("anime", { tags: ["Comedy"] })).toEqual(["deck:3"]);
    expect(await keys("anime", { tags: ["School", "Slice of Life"] })).toEqual(["deck:1"]);
    expect(await keys("anime", { tags: ["School"], excludeTags: ["Gore"] })).toEqual(["deck:1"]);
  });

  it("applies muted tags unless one is asked for by name or they're switched off", async () => {
    const viewer = { ...SAFE, mutedTags: ["gore", "COMEDY"] };
    expect(await keys("anime", {}, viewer)).toEqual(["deck:1"]);
    expect(await keys("anime", { tags: ["Gore"] }, viewer)).toEqual(["deck:2"]);
    expect(await keys("anime", { ignoreMuted: true }, viewer)).toHaveLength(3);
  });

  it("doesn't match on a spoiler tag, but does exclude by one", async () => {
    expect(await keys("visual_novel", { tags: ["Amnesia"] })).toEqual([]);
    expect(await keys("visual_novel", { excludeTags: ["Amnesia"] })).toEqual(["vndb:v30"]);
  });

  it("hides owned or just finished titles, by deck and by VNDB id", async () => {
    const viewer = { ...SAFE, ownedDecks: new Set([1, 2]), finishedDecks: new Set([1]), ownedKeys: new Set(["vndb:v30"]) };
    expect(await keys("anime", { hideOwned: true }, viewer)).toEqual(["deck:3"]);
    expect(await sorted("anime", { hideFinished: true }, viewer)).toEqual(["deck:2", "deck:3"]);
    expect(await keys("visual_novel", { hideOwned: true }, viewer)).toEqual(["deck:20"]);
  });

  it("searches any title, folded", async () => {
    expect(await keys("anime", { q: "TITLE 2" })).toEqual(["deck:2"]);
    expect(await keys("anime", { q: "作品３" })).toEqual(["deck:3"]);
    expect(await keys("anime", { q: "100%" })).toEqual([]);
  });

  it("has anime facets", async () => {
    expect(await keys("anime", { maxSpeechSpeed: 280 })).toEqual(["deck:1"]);
    expect(await keys("anime", { season: "2026-FALL" })).toEqual(["deck:1"]);
    expect(await keys("anime", { format: "movie" })).toEqual(["deck:3"]);
    expect(await sorted("anime", { format: "tv" })).toEqual(["deck:1", "deck:2"]);
    expect(await keys("anime", { minDialoguePct: 50 })).toEqual(["deck:1"]);
    expect(await keys("anime", { length: "long" })).toEqual(["deck:2"]);
    expect(await keys("anime", { yearMax: 2016 })).toEqual(["deck:3"]);
  });

  it("has visual novel facets, with VNDB's length standing in for a missing character count", async () => {
    expect(await keys("visual_novel", { voiced: "full" })).toEqual(["deck:20"]);
    expect(await keys("visual_novel", { platform: "swi" })).toEqual(["deck:20"]);
    expect(await keys("visual_novel", { tech: ["Kinetic Novel"] })).toEqual(["vndb:v30"]);
    expect(await keys("visual_novel", { freeware: true })).toEqual(["vndb:v30"]);
    expect(await keys("visual_novel", { vnLength: 2 })).toEqual(["vndb:v30"]);
    expect(await keys("visual_novel", { hasJiten: true })).toEqual(["deck:20"]);
    expect(await sorted("visual_novel", { length: "short" })).toEqual(["deck:20", "vndb:v30"]);
    expect(await keys("visual_novel", { length: "epic", includeSequels: true })).toEqual(["vndb:v31"]);
  });

  it("has novel and manga facets", async () => {
    expect(await keys("light_novel", { webNovel: "only" })).toEqual(["deck:41"]);
    expect(await keys("light_novel", { webNovel: "exclude" })).toEqual(["deck:40"]);
    expect(await keys("manga", { maxVolumes: 5 })).toEqual(["deck:90"]);
    expect(await keys("manga", { demographic: "Seinen" })).toEqual(["deck:91"]);
    expect(await keys("manga", { status: "completed" })).toEqual(["deck:91"]);
  });
});

describe("sorting, paging and community numbers", () => {
  it("sorts", async () => {
    expect(await keys("anime", { sort: "easiest" })).toEqual(["deck:1", "deck:2", "deck:3"]);
    expect(await keys("anime", { sort: "hardest" })).toEqual(["deck:3", "deck:2", "deck:1"]);
    // Jiten's 0 means "no speech measured", not the slowest there is.
    expect(await keys("anime", { sort: "slowest_speech" })).toEqual(["deck:1", "deck:2", "deck:3"]);
    expect(await keys("anime", { sort: "newest" })).toEqual(["deck:1", "deck:2", "deck:3"]);
    expect(await keys("visual_novel", { sort: "popular", nsfw: "all" }, SHOW).then((k) => k[0])).toBe("deck:21");
    expect(await keys("anime", { sort: "recommended" }, { ...SAFE, level: 3.4 }).then((k) => k[0])).toBe("deck:3");
  });

  it("counts public learners once each and keeps their votes apart from Jiten's difficulty", async () => {
    const { items } = await searchCatalog("anime", { sort: "community" }, SAFE, {}, db);
    expect(items.map((i) => [i.key, i.learners])).toEqual([
      ["deck:3", 2],
      ["deck:1", 1],
      ["deck:2", 0],
    ]);
    expect(items[0]).toMatchObject({ difficulty: 3.5, communityDifficulty: { average: 4.5, votes: 2 } });

    const byEasiest = await searchCatalog("anime", { sort: "easiest" }, SAFE, {}, db);
    expect(byEasiest.items.map((i) => [i.key, i.learners])).toEqual([
      ["deck:1", 1],
      ["deck:2", 0],
      ["deck:3", 2],
    ]);
    expect(byEasiest.items[2].communityDifficulty).toEqual({ average: 4.5, votes: 2 });
  });

  it("pages with a total and clamps a page past the end", async () => {
    const first = await searchCatalog("anime", { sort: "easiest" }, SAFE, { pageSize: 2 }, db);
    expect(first).toMatchObject({ total: 3, page: 1, pages: 2 });
    const last = await searchCatalog("anime", { sort: "easiest", page: 9 }, SAFE, { pageSize: 2 }, db);
    expect(last.page).toBe(2);
    expect(last.items.map((i) => i.key)).toEqual(["deck:3"]);
  });

  it("opens the richest source a deck links to", async () => {
    const { items } = await searchCatalog("anime", { sort: "easiest" }, SAFE, {}, db);
    expect(items[0].result).toMatchObject({ source: "anilist", sourceId: "101", badges: { deckId: 1, difficulty: expect.closeTo(1.2), speechSpeed: 260 } });
    expect(items[1].result).toMatchObject({ source: "jiten", sourceId: "2" });
  });
});

describe("buildLadder", () => {
  it("climbs without going down, repeating or suggesting owned titles", async () => {
    await db.insert(schema.jitenDecks).values(Array.from({ length: 12 }, (_, i) => deck(500 + i, { mediaType: 9, difficultyRaw: 1 + i * 0.1 })));
    const steps = await buildLadder({ medium: "manga", start: 1 }, { ...SAFE, ownedDecks: new Set([500]) }, db);
    const levels = steps.map((s) => s.difficulty!);
    expect(steps).toHaveLength(6);
    expect(levels).toEqual([...levels].sort((a, b) => a - b));
    expect(new Set(steps.map((s) => s.key)).size).toBe(6);
    expect(steps.map((s) => s.key)).not.toContain("deck:500");
    expect(levels.at(-1)! - levels[0]).toBeGreaterThan(0.7);
  });
});
