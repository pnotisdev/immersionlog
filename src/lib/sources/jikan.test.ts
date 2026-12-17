import { afterEach, describe, expect, it, vi } from "vitest";
import { _resetJikanOutage, fromJikanAnime, fromJikanManga, parseJikanDurationMinutes, parseMalUrl, searchJikan } from "./jikan";

describe("Jikan / MyAnimeList", () => {
  it("parses MAL anime and manga URLs and rejects other paths", () => {
    expect(parseMalUrl(new URL("https://myanimelist.net/anime/52991/Sousou_no_Frieren"))).toEqual({
      sourceId: "anime:52991",
      canonicalUrl: "https://myanimelist.net/anime/52991",
    });
    expect(parseMalUrl(new URL("https://www.myanimelist.net/manga/13/One_Piece/characters"))).toEqual({
      sourceId: "manga:13",
      canonicalUrl: "https://myanimelist.net/manga/13",
    });
    expect(parseMalUrl(new URL("https://myanimelist.net/profile/someone"))).toBeNull();
  });

  it("parses Jikan duration strings to minutes", () => {
    expect(parseJikanDurationMinutes("24 min per ep")).toBe(24);
    expect(parseJikanDurationMinutes("1 hr 52 min")).toBe(112);
    expect(parseJikanDurationMinutes("Unknown")).toBeNull();
  });

  it("normalizes anime responses and validates MAL cover host", () => {
    const r = fromJikanAnime({
      mal_id: 52991,
      title: "Sousou no Frieren",
      title_english: "Frieren: Beyond Journey's End",
      title_japanese: "葬送のフリーレン",
      type: "TV",
      episodes: 28,
      duration: "24 min per ep",
      score: 9.3,
      year: 2023,
      studios: [{ name: "Madhouse" }],
      images: { webp: { large_image_url: "https://cdn.myanimelist.net/images/anime/1015/138006l.webp" } },
    });
    expect(r).toMatchObject({
      source: "jikan",
      sourceId: "anime:52991",
      mediaType: "anime",
      title: "Frieren: Beyond Journey's End",
      titleNative: "葬送のフリーレン",
      totalAmount: 28,
      totalUnit: "episodes",
      coverUrl: "https://cdn.myanimelist.net/images/anime/1015/138006l.webp",
    });
    expect(r.metadata).toMatchObject({ episodeMinutes: 24, malId: 52991 });

    const badCover = fromJikanAnime({
      mal_id: 1,
      title: "X",
      images: { jpg: { large_image_url: "https://evil.example/a.jpg" } },
    });
    expect(badCover.coverUrl).toBeNull();
  });

  it("detects light novels vs manga in MAL responses", () => {
    const ln = fromJikanManga({ mal_id: 5472, title: "Spice and Wolf", type: "Light Novel", volumes: 24, chapters: 100 });
    expect(ln.mediaType).toBe("light_novel");
    expect(ln.totalAmount).toBe(24);
    expect(ln.totalUnit).toBe("volumes");

    const manga = fromJikanManga({ mal_id: 104, title: "Yotsuba&!", type: "Manga", chapters: 115, volumes: 16 });
    expect(manga.mediaType).toBe("manga");
    expect(manga.totalAmount).toBe(115);
    expect(manga.totalUnit).toBe("chapters");
  });
});

describe("Jikan outages", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    _resetJikanOutage();
  });

  it("skips Jikan for a while after it stops answering, and says so once", async () => {
    const fetchMock = vi.fn(async (): Promise<Response> => {
      throw new TypeError("fetch failed", { cause: new Error("connect ETIMEDOUT 135.181.39.91:443") });
    });
    vi.stubGlobal("fetch", fetchMock);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    await expect(searchJikan("anime", "frieren")).rejects.toThrow();
    const calls = fetchMock.mock.calls.length;
    expect(calls).toBeGreaterThan(0);

    // Skipped without a request, and without another log line.
    await expect(searchJikan("anime", "frieren")).rejects.toMatchObject({ detail: "jikan_skipped" });
    expect(fetchMock).toHaveBeenCalledTimes(calls);
    expect(warn).toHaveBeenCalledTimes(1);

    _resetJikanOutage();
    fetchMock.mockImplementation(async () => Response.json({ data: [] }));
    await expect(searchJikan("anime", "frieren")).resolves.toEqual({ results: [] });
  });

  it("keeps asking after an answer it didn't like", async () => {
    const fetchMock = vi.fn(async () => new Response("nope", { status: 404 }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(searchJikan("anime", "x")).rejects.toMatchObject({ code: "not_found" });
    await expect(searchJikan("anime", "x")).rejects.toMatchObject({ code: "not_found" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
