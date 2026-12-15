/**
 * The promise the public site makes: an 18+ work, or a cover marked explicit, never shows
 * up for someone who isn't signed in with such titles turned on. Everything here runs the
 * real queries against one database that holds an 18+ title with a safe-looking cover, one
 * with an explicit cover, and an ordinary one.
 */
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { Db } from "@/db";
import * as schema from "@/db/schema";
import { migratedDb } from "./jiten-test-helpers";

const holder = vi.hoisted(() => ({ db: null as unknown as Record<PropertyKey, unknown> }));
vi.mock("@/db", async () => ({
  schema: await vi.importActual("@/db/schema"),
  db: new Proxy({}, { get: (_t, p) => { const v = holder.db[p]; return typeof v === "function" ? v.bind(holder.db) : v; } }),
}));

const { isRestrictedCover, markCover, publicCover } = await import("./adult-cover");
const { autoBannerFor, catalog, explore, sitemapEntries, titles, vnView } = await (async () => {
  const [{ listPublicTitles }, { exploreLists, ANONYMOUS }, { searchCatalog }, { default: sitemap }, banner, vnView] = await Promise.all([
    import("./titles"),
    import("./list-queries"),
    import("./discover-catalog"),
    import("@/app/sitemap"),
    import("./banner-queries"),
    import("./vn-view"),
  ]);
  return {
    titles: listPublicTitles,
    explore: () => exploreLists(ANONYMOUS),
    catalog: () => searchCatalog("visual_novel", { nsfw: "all", includeSequels: true }, { mode: "safe" }),
    sitemapEntries: sitemap,
    autoBannerFor: banner.autoBanner,
    vnView,
  };
})();
const { nsfwModeOf } = await import("./nsfw");

const ADULT_SAFE_COVER = "https://t.vndb.org/cv/1.jpg#r18";
const ADULT_EXPLICIT = "https://t.vndb.org/cv/2.jpg#adult";
const CLEAN = "https://t.vndb.org/cv/3.jpg";

let db: Db;
beforeAll(async () => {
  db = await migratedDb();
  holder.db = db as unknown as Record<PropertyKey, unknown>;
  const jiten = (deckId: number) => ({ deckId, characterCount: 10_000, difficulty: 2 });
  const items = await db
    .insert(schema.mediaItems)
    .values([
      { slug: "eroge-safe-cover", type: "visual_novel", title: "Eroge one", source: "vndb", sourceId: "v1", coverUrl: ADULT_SAFE_COVER, metadata: { adult: true, explicitCover: false, jiten: jiten(1) } },
      { slug: "eroge-explicit", type: "visual_novel", title: "Eroge two", source: "vndb", sourceId: "v2", coverUrl: ADULT_EXPLICIT, metadata: { adult: true, explicitCover: true, jiten: jiten(2) } },
      { slug: "clean", type: "visual_novel", title: "Clean", source: "vndb", sourceId: "v3", coverUrl: CLEAN, metadata: { adult: false, jiten: jiten(3) } },
    ])
    .returning({ id: schema.mediaItems.id });
  await db.insert(schema.jitenDecks).values([1, 2, 3].map((id) => ({ deckId: id, mediaType: 7, originalTitle: `VN ${id}`, coverUrl: `https://cdn.jiten.moe/${id}/cover.jpg` })));
  await db.insert(schema.jitenDeckLinks).values([1, 2, 3].map((id) => ({ deckId: id, linkType: 2, source: "vndb", sourceId: `v${id}`, url: `https://vndb.org/v${id}` })));
  await db.insert(schema.vndbVns).values([1, 2, 3].map((id) => ({ vndbId: `v${id}`, title: `VN ${id}`, olang: "ja", isAdult: id !== 3, explicitCover: id === 2, coverUrl: CLEAN })));
  const lists = await db
    .insert(schema.mediaLists)
    .values([
      { slug: "mixed", userId: "u1", title: "Mixed", itemCount: 3 },
      { slug: "flagged", userId: "u1", title: "Flagged", itemCount: 3, isNsfw: true },
      { slug: "fine", userId: "u1", title: "Fine", itemCount: 3 },
    ])
    .returning({ id: schema.mediaLists.id });
  await db.insert(schema.mediaListItems).values([
    ...items.map((i, position) => ({ listId: lists[0].id, mediaItemId: i.id, position })),
    { listId: lists[1].id, mediaItemId: items[2].id, position: 0 },
    { listId: lists[2].id, mediaItemId: items[2].id, position: 0 },
  ]);
}, 60_000);

describe("signed out, or with 18+ titles hidden", () => {
  it("has no mode but safe without an account, and by default with one", () => {
    expect(nsfwModeOf(null)).toBe("safe");
    expect(nsfwModeOf({})).toBe("safe");
    expect(nsfwModeOf({ nsfwMode: "everything" })).toBe("safe");
    expect(nsfwModeOf({ nsfwMode: "safe", showAdultCovers: true })).toBe("safe");
  });

  it("/titles", async () => {
    const all = await titles();
    expect(all.map((t) => t.slug)).toEqual(["clean"]);
    expect(all.some((t) => isRestrictedCover(t.coverUrl))).toBe(false);
  });

  it("/lists, covers included", async () => {
    const { lists, total } = await explore();
    expect(total).toBe(1);
    expect(lists.map((l) => l.slug)).toEqual(["fine"]);
    expect(lists.flatMap((l) => l.covers).some((c) => isRestrictedCover(c.url))).toBe(false);
  });

  it("/discover", async () => {
    const { items } = await catalog();
    expect(items.map((i) => i.key)).toEqual(["deck:3"]);
    expect(items.some((i) => isRestrictedCover(i.result.coverUrl))).toBe(false);
  });

  it("sitemap.xml", async () => {
    const urls = (await sitemapEntries()).map((e) => e.url);
    expect(urls.filter((u) => /\/(titles|lists)\/./.test(u)).map((u) => new URL(u).pathname)).toEqual(["/lists/fine", "/titles/clean"]);
  });

  it("a visual novel's own page: no sexual tags, no explicit screenshots, none at all from an 18+ work", () => {
    const shots = [
      { url: "a", thumbnail: "a", sexual: 0, violence: 0 },
      { url: "b", thumbnail: "b", sexual: 1.5, violence: 0 },
      { url: "c", thumbnail: "c", sexual: 0, violence: 1 },
    ];
    expect(vnView.visibleScreenshots({ screenshots: shots, isAdult: false }, "safe").map((s) => s.url)).toEqual(["a"]);
    expect(vnView.visibleScreenshots({ screenshots: shots, isAdult: true }, "safe")).toEqual([]);
    expect(vnView.visibleScreenshots({ screenshots: shots, isAdult: true }, "blur").map((s) => s.url)).toEqual(["a", "b#adult", "c#adult"]);
    const tags = [{ id: "g1", name: "Lewd", category: "ero" as const, rating: 3, spoiler: 0 }];
    expect(vnView.visibleTags(tags, "safe").sexual).toEqual([]);
    expect(vnView.visibleTags(tags, "blur").sexual).toHaveLength(1);
  });
});

describe("images everyone sees", () => {
  it("publicCover drops both marks", () => {
    expect([ADULT_SAFE_COVER, ADULT_EXPLICIT, CLEAN, null].map(publicCover)).toEqual([null, null, CLEAN, null]);
    expect(markCover(CLEAN, { adult: true, explicit: true })).toBe(`${CLEAN}#adult`);
    expect(markCover(ADULT_SAFE_COVER, { adult: true, explicit: false })).toBe(ADULT_SAFE_COVER);
    expect(markCover(CLEAN, { adult: false, explicit: false })).toBe(CLEAN);
  });

  it("the automatic profile banner skips every cover of an 18+ work", () => {
    const top = [ADULT_SAFE_COVER, ADULT_EXPLICIT, CLEAN].map((coverUrl) => ({ coverUrl, bannerUrl: coverUrl === CLEAN ? null : coverUrl }));
    expect(autoBannerFor(top as Parameters<typeof autoBannerFor>[0])).toMatchObject({ url: CLEAN, wide: false });
  });
});
