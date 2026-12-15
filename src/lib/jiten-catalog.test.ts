import { eq } from "drizzle-orm";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { Db } from "@/db";
import * as schema from "@/db/schema";
import { catalogSubDecks, findJitenMatch, getCatalogDeck, resetCatalogMemo, searchCatalog, upsertJitenDecks } from "./jiten-catalog";
import { catalogDecks, childDecks, fakeJiten, jitenFixture, migratedDb } from "./jiten-test-helpers";
import { autoLinkJiten, type ExternalItemInput, removeJitenLink, upsertExternalItem } from "./media-upsert";
import { getJitenDeck, jitenCandidates, jitenSubDecks, searchJitenCached } from "./sources/jiten";
import { compactTitle, crossLinks, parseJitenLink } from "./sources/jiten-deck";
import type { JitenStats } from "./sources/types";

let db: Db;
const [frieren, frierenManga, steinsGate] = catalogDecks();
const episodes = childDecks(frieren, 28);

beforeAll(async () => {
  db = await migratedDb();
  await upsertJitenDecks(db, catalogDecks(), { origin: "list" });
  await upsertJitenDecks(db, episodes.slice(0, 25), { origin: "detail", childOrderStart: 0 });
  await upsertJitenDecks(db, episodes.slice(25), { origin: "detail", childOrderStart: 25 });
}, 60_000);

/** Any fetch in a test that is supposed to stay local fails it. */
function forbidNetwork() {
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    throw new Error(`unexpected network call: ${String(input)}`);
  });
}

afterEach(() => vi.restoreAllMocks());

async function deckRow(id: number) {
  return db.query.jitenDecks.findFirst({ where: eq(schema.jitenDecks.deckId, id) });
}

describe("parseJitenLink", () => {
  it.each([
    ["https://anilist.co/anime/154587", "anilist", "154587"],
    ["https://anilist.co/manga/118586/Sousou-no-Frieren/", "anilist", "118586"],
    ["https://myanimelist.net/anime/52991", "jikan", "anime:52991"],
    ["https://myanimelist.net/manga/142819", "jikan", "manga:142819"],
    ["https://vndb.org/v2002", "vndb", "v2002"],
    ["https://www.themoviedb.org/tv/65693", "tmdb", "tv:65693"],
    ["https://www.themoviedb.org/movie/603-the-matrix", "tmdb", "movie:603"],
    ["https://www.imdb.com/title/tt0266308", "imdb", "tt0266308"],
    ["https://ncode.syosetu.com/n2267be/", "syosetu", "n2267be"],
    ["https://novel18.syosetu.com/n4285fy/", "syosetu", "r18:n4285fy"],
    ["https://bookmeter.com/books/10284700", "bookmeter", "10284700"],
    ["https://www.googleapis.com/books/v1/volumes/im6VCwAAQBAJ", "google_books", "im6VCwAAQBAJ"],
    ["https://www.google.co.jp/books/edition/コンビニ人間/mxDNDwAAQBAJ", "google_books", "mxDNDwAAQBAJ"],
    ["https://www.youtube.com/watch?v=dQw4w9WgXcQ", "youtube", "dQw4w9WgXcQ"],
    ["https://www.youtube.com/channel/UCdZHET-9_Comx6UaVTSETiQ", "youtube", "channel:UCdZHET-9_Comx6UaVTSETiQ"],
    ["https://www.igdb.com/games/persona-5-royal", "igdb", null],
    ["https://www.amazon.co.jp/dp/4834042006", "amazon", null],
    ["https://kakuyomu.jp/works/16816452219192161720", "kakuyomu", "16816452219192161720"],
    ["https://www.otomate.jp/9rips/info/", "web", null],
  ])("%s → %s %s", (url, source, sourceId) => {
    expect(parseJitenLink(url)).toMatchObject({ source, sourceId });
  });

  it("rejects malformed and non-http links, and crossLinks keeps only immersionlog sources over https", () => {
    expect(parseJitenLink("not a url")).toBeNull();
    expect(parseJitenLink("javascript:alert(1)")).toBeNull();
    expect(crossLinks(frieren)).toEqual({ anilist: "https://anilist.co/anime/154587", jikan: "https://myanimelist.net/anime/52991" });
    expect(crossLinks({ links: [{ linkType: 8, url: "https://www.igdb.com/games/x" }, { linkType: 2, url: "http://vndb.org/v1" }] })).toEqual({});
  });

  it("compactTitle folds case, width, spaces and punctuation", () => {
    expect(compactTitle("STEINS;GATE")).toBe(compactTitle("Steins Gate"));
    expect(compactTitle("ｓｔｅｉｎｓ・ｇａｔｅ　０")).toBe("steinsgate0");
    expect(compactTitle("葬送のフリーレン")).toBe("葬送のフリーレン");
  });
});

describe("upsertJitenDecks", () => {
  it("is idempotent: same rows, no link churn on a second pass", async () => {
    const before = await db.select().from(schema.jitenDeckLinks);
    const again = await upsertJitenDecks(db, catalogDecks(), { origin: "list" });
    expect(again).toEqual({ decks: 3, linksAdded: 0, linksRemoved: 0 });
    expect(await db.select().from(schema.jitenDeckLinks)).toEqual(before);
    expect((await db.select().from(schema.jitenDecks)).length).toBe(3 + 28);
  });

  it("normalizes the row: sentinels to null, CDN-only covers, aliases searchable, links mapped", async () => {
    const row = (await deckRow(40963))!;
    expect(row).toMatchObject({
      mediaType: 1,
      originalTitle: "葬送のフリーレン",
      releaseDate: "2023-09-29",
      coverUrl: "https://cdn.jiten.moe/40963/cover.jpg",
      difficulty: 2,
      difficultyRaw: 2.69,
      difficultyOverride: null,
      characterCount: 102481,
      uniqueWordCount: 5246,
      speechDuration: 26007157,
      popularityGlobalRank: 8,
      childrenDeckCount: 28,
      hasDetail: false,
    });
    expect(row.searchText).toContain("frierenatthefuneral");
    const child = (await deckRow(episodes[0].deckId))!;
    expect(child).toMatchObject({ parentDeckId: 40963, childOrder: 0, coverUrl: null, releaseDate: null, searchText: null, hasDetail: true });
    const links = await db.select().from(schema.jitenDeckLinks).where(eq(schema.jitenDeckLinks.deckId, 40963));
    expect(links.map((l) => [l.source, l.sourceId]).sort()).toEqual([
      ["anilist", "154587"],
      ["jikan", "anime:52991"],
    ]);
  });

  it("a detail payload (aliases always []) keeps the stored aliases; a changed sub-deck count resets has_detail", async () => {
    await db.update(schema.jitenDecks).set({ hasDetail: true }).where(eq(schema.jitenDecks.deckId, 40963));
    await upsertJitenDecks(db, [{ ...frieren, aliases: [], characterCount: 102500 }], { origin: "detail" });
    let row = (await deckRow(40963))!;
    expect(row.aliases).toEqual(frieren.aliases);
    expect(row.characterCount).toBe(102500);
    expect(row.hasDetail).toBe(true);

    await upsertJitenDecks(db, [{ ...frieren, childrenDeckCount: 29 }], { origin: "list" });
    row = (await deckRow(40963))!;
    expect(row.hasDetail).toBe(false);
    await upsertJitenDecks(db, catalogDecks(), { origin: "list" }); // restore
  });

  it("diffs links: a dropped link is removed, a new one added", async () => {
    const r = await upsertJitenDecks(db, [{ ...steinsGate, links: [{ linkType: 2, url: "https://vndb.org/v2002" }, { linkType: 1, url: "https://example.com/sg" }] }], { origin: "list" });
    expect(r).toMatchObject({ linksAdded: 1, linksRemoved: 0 });
    const back = await upsertJitenDecks(db, [steinsGate], { origin: "list" });
    expect(back).toMatchObject({ linksAdded: 0, linksRemoved: 1 });
  });
});

describe("local search (no network)", () => {
  it("matches original, romaji, English titles and aliases, ignoring case and punctuation", async () => {
    forbidNetwork();
    expect((await searchCatalog(db, "葬送のフリーレン")).map((d) => d.deckId).sort((a, b) => a - b)).toEqual([40963, 104950]);
    expect((await searchCatalog(db, "sousou no frieren", 1)).map((d) => d.deckId)).toEqual([40963]);
    expect((await searchCatalog(db, "Frieren at the Funeral")).map((d) => d.deckId)).toContain(40963);
    expect((await searchCatalog(db, "steins gate")).map((d) => d.deckId)).toEqual([283]);
    expect(await searchCatalog(db, "!!!")).toEqual([]);
  });

  it("whole-title matches rank first; popularity breaks ties; links come back for crossLinks", async () => {
    const [first] = await searchCatalog(db, "葬送のフリーレン");
    expect(first.deckId).toBe(40963); // popularityGlobalRank 8 beats the manga's
    expect(first.links?.map((l) => l.url)).toContain("https://anilist.co/anime/154587");
  });

  it("runs Kechimochi's progressive fallback against the mirror (typed → untyped → trimmed)", async () => {
    forbidNetwork();
    resetCatalogMemo(db);
    // "Steins;Gate 0" isn't a deck; dropping the digit (or the last word) finds STEINS;GATE.
    expect((await searchJitenCached("Steins;Gate 0", "visual_novel", db)).map((d) => d.deckId)).toEqual([283]);
    // No anime called this; the untyped retry finds the manga.
    const manga = await searchJitenCached("Sousou no Frieren", "drama_cd", db);
    expect(manga.map((d) => d.deckId).sort((a, b) => a - b)).toEqual([40963, 104950]);
    const candidates = await jitenCandidates("葬送のフリーレン 第2期 特別編", "anime", db);
    expect(candidates[0]).toMatchObject({ deckId: 40963, typeLabel: "Anime", childrenDeckCount: 28, characterCount: 102481 });
  });

  it("more than 25 hits keeps only whole-title matches", async () => {
    const many = Array.from({ length: 30 }, (_, i) => ({ ...steinsGate, deckId: 900_000 + i, originalTitle: `Gate ${i}`, romajiTitle: null, englishTitle: null, aliases: [], links: [] }));
    await upsertJitenDecks(db, [...many, { ...steinsGate, deckId: 900_100, originalTitle: "Gate", romajiTitle: null, englishTitle: null, aliases: [], links: [] }], { origin: "list" });
    expect((await searchCatalog(db, "gate")).map((d) => d.deckId)).toEqual([900_100]);
    await db.delete(schema.jitenDecks).where(eq(schema.jitenDecks.originalTitle, "Gate"));
    for (const d of many) await db.delete(schema.jitenDecks).where(eq(schema.jitenDecks.deckId, d.deckId));
  });
});

describe("local sub-decks and deck reads (no network)", () => {
  it("pages children in Jiten's order, 25 at a time, with the series cover", async () => {
    forbidNetwork();
    const first = await jitenSubDecks(40963, 0, db);
    expect(first.total).toBe(28);
    expect(first.items).toHaveLength(25);
    expect(first.items[0]).toMatchObject({ deckId: episodes[0].deckId, title: "Episode 1", coverUrl: "https://cdn.jiten.moe/40963/cover.jpg" });
    const second = await jitenSubDecks(40963, 25, db);
    expect(second.items.map((d) => d.title)).toEqual(["Episode 26", "Episode 27", "Episode 28"]);
  });

  it("an incompletely mirrored deck isn't served locally", async () => {
    await upsertJitenDecks(db, childDecks(frierenManga, 3), { origin: "detail", childOrderStart: 0 }); // 3 of 15
    expect(await catalogSubDecks(db, 104950)).toBeNull();
  });

  it("getJitenDeck returns a child with its series from the mirror", async () => {
    forbidNetwork();
    const { main, parent } = await getJitenDeck(episodes[2].deckId, db);
    expect(main.originalTitle).toBe("Episode 3");
    expect(parent?.deckId).toBe(40963);
  });

  it("falls back to the live API for an unknown deck and writes it through", async () => {
    const fake = fakeJiten([...catalogDecks(), { ...steinsGate, deckId: 777, originalTitle: "新しいデッキ", links: [] }], {});
    const spy = vi.spyOn(globalThis, "fetch").mockImplementation(fake.fetch);
    const { main } = await getJitenDeck(777, db);
    expect(main.originalTitle).toBe("新しいデッキ");
    expect(spy).toHaveBeenCalledTimes(1);
    expect(await getCatalogDeck(db, 777)).not.toBeNull();
    await getJitenDeck(777, db);
    expect(spy).toHaveBeenCalledTimes(1); // second read is local
  });
});

const item = (over: Partial<ExternalItemInput> = {}): ExternalItemInput => ({
  source: "anilist",
  sourceId: "154587",
  mediaType: "anime",
  title: "Frieren",
  titleNative: "葬送のフリーレン",
  coverUrl: null,
  year: 2023,
  description: null,
  externalUrl: "https://anilist.co/anime/154587",
  totalAmount: 28,
  totalUnit: "episodes",
  metadata: { episodeMinutes: 24 },
  ...over,
});

async function itemRow(id: string) {
  return (await db.query.mediaItems.findFirst({ where: eq(schema.mediaItems.id, id) }))!;
}

describe("auto-enrichment through jiten_deck_links", () => {
  it("an AniList anime gets Jiten stats and links.jiten on import, keeping its episode total", async () => {
    const { id } = await upsertExternalItem(db, item(), "u1");
    const r = await itemRow(id);
    expect(r.metadata).toMatchObject({
      episodeMinutes: 24,
      jiten: { deckId: 40963, characterCount: 102481, uniqueWords: 5246, speechSpeed: 279.1, dialoguePercentage: 100 },
      links: { jiten: "https://jiten.moe/decks/media/40963/detail" },
    });
    expect((r.metadata?.jiten as JitenStats).sentenceCount).toBeUndefined(); // Jiten's 0 = not computed
    expect(r.totalAmount).toBe(28);
    expect(r.totalUnit).toBe("episodes");
  });

  it("matches MAL items by kind:id and VNDB items, filling a VN's character total", async () => {
    const mal = await upsertExternalItem(db, item({ source: "jikan", sourceId: "anime:52991", externalUrl: null }), "u1");
    expect((await itemRow(mal.id)).metadata).toMatchObject({ jiten: { deckId: 40963 } });
    const vn = await upsertExternalItem(
      db,
      item({ source: "vndb", sourceId: "v2002", mediaType: "visual_novel", totalAmount: null, totalUnit: null, metadata: {} }),
      "u1",
    );
    const r = await itemRow(vn.id);
    expect(r.metadata).toMatchObject({ jiten: { deckId: 283 } });
    expect(r.totalUnit).toBe("characters");
    expect(r.totalAmount).toBe(steinsGate.characterCount);
  });

  it("rejects a deck of the wrong type (an AniList id seen as a light novel)", async () => {
    expect(await findJitenMatch(db, "anilist", "118586", "light_novel")).toBeNull();
    expect((await findJitenMatch(db, "anilist", "118586", "manga"))?.deckId).toBe(104950);
  });

  it("never replaces a user's own link, and respects a deliberate unlink across re-imports", async () => {
    const { id } = await upsertExternalItem(db, item({ sourceId: "154587-manual", metadata: {} }), "u1");
    await db.insert(schema.jitenDeckLinks).values({ deckId: 104950, linkType: 4, source: "anilist", sourceId: "154587-manual", url: "https://anilist.co/anime/154587-manual" });
    // Someone linked another deck by hand meanwhile.
    await db
      .update(schema.mediaItems)
      .set({ metadata: { jiten: { deckId: 283, parentDeckId: null, fetchedAt: "x" }, links: { jiten: "https://jiten.moe/decks/media/283/detail" } } })
      .where(eq(schema.mediaItems.id, id));
    expect(await autoLinkJiten(db, await itemRow(id))).toBeNull();
    expect((await itemRow(id)).metadata).toMatchObject({ jiten: { deckId: 283 } });

    // Unlinked on purpose: neither a re-import nor the sync puts it back.
    await removeJitenLink(db, await itemRow(id));
    await upsertExternalItem(db, item({ sourceId: "154587-manual", metadata: { episodeMinutes: 25 } }), "u1");
    const r = await itemRow(id);
    expect(r.metadata).toEqual({ episodeMinutes: 25, jitenUnlinked: true });
  });

  it("skips manual and Jiten-sourced items", async () => {
    expect(await autoLinkJiten(db, { id: "x", type: "anime", source: "jiten", sourceId: "40963", totalAmount: null, totalUnit: null, metadata: {} })).toBeNull();
    expect(await autoLinkJiten(db, { id: "x", type: "anime", source: "manual", sourceId: null, totalAmount: null, totalUnit: null, metadata: {} })).toBeNull();
  });
});

describe("fixtures stay in sync with the live payload shape", () => {
  it("detail payloads send aliases: [] (why detail upserts keep stored aliases)", () => {
    expect(jitenFixture("jiten-detail-parent.json").data.mainDeck.aliases).toEqual([]);
    expect(frieren.aliases?.length).toBeGreaterThan(0);
  });
});
