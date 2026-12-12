import { describe, expect, it } from "vitest";
import { fromJikanAnime, fromJikanManga, parseJikanDurationMinutes, parseMalUrl } from "./jikan";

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
