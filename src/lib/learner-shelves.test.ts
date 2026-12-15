import { beforeAll, describe, expect, it, vi } from "vitest";
import type { Db } from "@/db";
import * as schema from "@/db/schema";
import { migratedDb } from "./jiten-test-helpers";

vi.mock("@/lib/cache-store", () => ({ cacheGet: vi.fn(async () => undefined), cacheSet: vi.fn(async () => undefined) }));
vi.mock("@/lib/sources/vndb", async (original) => ({ ...(await original<typeof import("@/lib/sources/vndb")>()), allAgesVns: vi.fn(async () => new Set()) }));

const { allAgesVns } = await import("@/lib/sources/vndb");
const { getCatalogViewer, getLearnerProfile, getTitleComparison, nextInSeries, tastePicks } = await import("./learner-picks");
const { difficultyForExternal, withBadges } = await import("./external-badges");

type Deck = typeof schema.jitenDecks.$inferInsert;
const t = (name: string) => ({ tagId: name.length, name, percentage: 90 });
const deck = (deckId: number, over: Partial<Deck> = {}): Deck => ({
  deckId,
  mediaType: 1,
  originalTitle: `作品${deckId}`,
  englishTitle: `Title ${deckId}`,
  coverUrl: "https://cdn.jiten.moe/cover.jpg",
  difficultyRaw: 2,
  characterCount: 20_000,
  externalRating: 80,
  tags: [],
  relationships: [],
  genres: [],
  ...over,
});
const sequelOf = (id: number) => ({ relationships: [{ targetDeckId: id, relationshipType: 1, isInverse: false }] });

let db: Db;
beforeAll(async () => {
  db = await migratedDb();
  await db.insert(schema.jitenDecks).values([
    deck(1, { tags: [t("Sports")] }),
    deck(2, { mediaType: 9, tags: [t("Cooking")], difficultyRaw: 2.2 }),
    deck(10, { ...sequelOf(1), tags: [t("Sports")] }),
    deck(11, { ...sequelOf(1), genres: [18] }),
    deck(12, sequelOf(99)),
    deck(20, { tags: [t("Sports")] }),
    deck(21, { mediaType: 9, tags: [t("Cooking")] }),
    deck(22, { tags: [t("Sports"), t("Gore")] }),
    deck(23, { tags: [t("Sports")], difficultyRaw: 4.5 }),
    deck(24, { tags: [t("Sports")], difficultyRaw: 2.6 }),
    deck(25, { tags: [t("Sports")], difficultyRaw: 1.2 }),
    deck(70, { mediaType: 7, tags: [t("Mystery")] }),
    deck(71, { mediaType: 7, tags: [t("Mystery")] }),
    deck(72, { mediaType: 7, tags: [t("Mystery")] }),
  ]);
  await db.insert(schema.jitenDeckLinks).values([
    ...[70, 71, 72].map((id) => ({ deckId: id, linkType: 2, source: "vndb", sourceId: `v${id}`, url: `https://vndb.org/v${id}` })),
    { deckId: 20, linkType: 4, source: "anilist", sourceId: "20", url: "https://anilist.co/anime/20" },
  ]);
  const vn = (id: number, over = {}) => ({ vndbId: `v${id}`, title: `VN ${id}`, olang: "ja", isAdult: false, coverUrl: "https://t.vndb.org/1.jpg", ...over });
  await db.insert(schema.vndbVns).values([
    vn(70, { relations: [{ id: "v80", title: "VN 80", relation: "seq", official: true }, { id: "v81", title: "VN 81", relation: "seq", official: true }, { id: "v82", title: "Doujin", relation: "seq", official: false }] }),
    vn(71, { isAdult: true }),
    vn(72, { voicedLevel: 4 }),
    vn(80),
    vn(81, { isAdult: true }),
    vn(82),
  ]);
  const item = (n: number, type: schema.MediaType, source: schema.MediaSource, sourceId: string, deckId: number) => ({ id: `00000000-0000-4000-8000-00000000000${n}`, type, title: `Liked ${deckId}`, source, sourceId, metadata: { jiten: { deckId, parentDeckId: null, difficulty: 2 } } });
  const items = [item(1, "anime", "anilist", "1", 1), item(2, "manga", "anilist", "2", 2), item(3, "visual_novel", "vndb", "v70", 70)];
  await db.insert(schema.mediaItems).values(items);
  await db.insert(schema.libraryEntries).values([
    { userId: "u1", mediaItemId: items[0].id, status: "finished", rating: 9, finishedAt: "2026-01-01" },
    { userId: "u1", mediaItemId: items[1].id, status: "active", rating: 10 },
    { userId: "u1", mediaItemId: items[2].id, status: "finished", finishedAt: "2026-02-01" },
  ]);
  await db.insert(schema.userDismissedMedia).values({ userId: "u1", source: "anilist", sourceId: "20", deckId: 20 });
}, 60_000);

describe("getLearnerProfile", () => {
  it("anchors on what they rated highly, then what they finished last, across media", async () => {
    const p = await getLearnerProfile("u1", db);
    expect(new Set(p.anchors.slice(0, 2).map((a) => a.row.deckId))).toEqual(new Set([1, 2]));
    expect(p.anchors[2].row.deckId).toBe(70);
    expect(p.finished).toEqual(new Set([1, 70]));
    expect(p.finishedKeys).toEqual(new Set(["anilist:1", "vndb:v70"]));
    expect(p.dismissed).toEqual(new Set([20]));
  });

  it("feeds the catalogue viewer with the account's settings", async () => {
    expect(await getCatalogViewer({ id: "u1", nsfwMode: "blur", mutedTags: ["Gore"] }, db)).toMatchObject({ mode: "blur", mutedTags: ["Gore"], ownedDecks: new Set([1, 2, 70]) });
  });
});

describe("tastePicks", () => {
  it("draws on every liked title and leaves out dismissed, muted, owned, related and far-off ones", async () => {
    const p = await getLearnerProfile("u1", db);
    const picks = await tastePicks(p, db, { mutedTags: ["gore"] });
    const because = Object.fromEntries(picks.map((x) => [x.deckId, x.because]));
    expect(because).toMatchObject({ 21: "Liked 2", 72: "Liked 70" });
    for (const id of [1, 2, 10, 20, 22, 23, 70, 71]) expect(because).not.toHaveProperty(String(id));
    expect(allAgesVns).not.toHaveBeenCalled();
  });

  it("includes 18+ visual novels, cover marked, once the member allows them", async () => {
    const picks = await tastePicks(await getLearnerProfile("u1", db), db, { mode: "show" });
    expect(picks.find((x) => x.deckId === 71)?.result.coverUrl).toMatch(/#r18$/);
  });
});

describe("nextInSeries", () => {
  it("finds sequels of finished titles through Jiten and VNDB, official and all-ages only", async () => {
    const picks = await nextInSeries(await getLearnerProfile("u1", db), db);
    expect(picks.map((p) => `${p.result.source}:${p.result.sourceId}`).sort()).toEqual(["jiten:10", "vndb:v80"]);
    const open = await nextInSeries(await getLearnerProfile("u1", db), db, { mode: "show" });
    expect(open.map((p) => `${p.result.source}:${p.result.sourceId}`).sort()).toEqual(["jiten:10", "jiten:11", "vndb:v80", "vndb:v81"]);
  });
});

describe("getTitleComparison", () => {
  it("offers easier, similar and harder titles that share tags", async () => {
    const c = await getTitleComparison({ deckId: 1, parentDeckId: null, difficulty: 2, fetchedAt: "" }, "anime", db);
    const ids = (k: "easier" | "similar" | "harder") => c![k].map((p) => p.deckId).sort();
    expect(ids("easier")).toEqual([25]);
    expect(ids("similar")).toEqual([20, 22]);
    expect(ids("harder")).toEqual([24]);
  });
});

describe("badges for other sites' titles", () => {
  it("looks Jiten's numbers up by source and id, and VNDB's voice tier", async () => {
    expect(await difficultyForExternal("anilist", ["20", "nope"], db)).toEqual(new Map([["20", { deckId: 20, difficulty: 2, characterCount: 20_000, speechSpeed: null }]]));
    const base = { mediaType: "visual_novel" as const, title: "x", titleNative: null, coverUrl: null, bannerUrl: null, year: null, description: null, externalUrl: null, totalAmount: null, totalUnit: null };
    const [a, b] = await withBadges([{ ...base, source: "vndb", sourceId: "v72" }, { ...base, source: "vndb", sourceId: "v999" }], db);
    expect(a.badges).toMatchObject({ deckId: 72, difficulty: 2, voicedLevel: 4 });
    expect(b.badges).toBeUndefined();
  });
});
