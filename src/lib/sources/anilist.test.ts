import { afterEach, describe, expect, it, vi } from "vitest";
import { type AniListMedia, animeSeasonOf, aniListToResult, browseAniListSeason, searchAniList } from "./anilist";

const media = (over: Partial<AniListMedia> = {}): AniListMedia => ({
  id: 1,
  title: { romaji: "Romaji", english: null, native: "題名" },
  coverImage: { large: "https://s4.anilist.co/1.jpg" },
  bannerImage: "https://s4.anilist.co/b.jpg",
  episodes: 12,
  chapters: null,
  volumes: null,
  duration: 24,
  format: "TV",
  startDate: { year: 2026 },
  siteUrl: "https://anilist.co/anime/1",
  description: null,
  ...over,
});
const tag = (name: string, over = {}) => ({ name, rank: 80, isMediaSpoiler: false, isGeneralSpoiler: false, isAdult: false, ...over });

function stub(results: AniListMedia[]) {
  const sent: Record<string, unknown>[] = [];
  vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
    sent.push(JSON.parse(String(init.body)).variables);
    return Response.json({ data: { Page: { media: results } } });
  });
  return sent;
}
afterEach(() => vi.unstubAllGlobals());

describe("aniListToResult", () => {
  it("keeps status, season and well-voted spoiler-free tags", () => {
    const r = aniListToResult(
      media({ status: "RELEASING", season: "FALL", seasonYear: 2026, tags: [tag("Weak", { rank: 59 }), tag("School", { rank: 70 }), tag("Twist", { isMediaSpoiler: true }), tag("Death", { isGeneralSpoiler: true }), tag("Band", { rank: 95 }), tag("Lewd", { isAdult: true })] }),
      "anime",
    );
    expect(r.metadata).toMatchObject({ status: "RELEASING", season: "FALL", seasonYear: 2026, tags: ["Band", "School"] });
    expect(r.metadata).not.toHaveProperty("adult");
    expect(r.coverUrl).toBe("https://s4.anilist.co/1.jpg");
  });

  it("marks an 18+ title's art as explicit: AniList doesn't rate images", () => {
    const r = aniListToResult(media({ isAdult: true }), "anime");
    expect(r).toMatchObject({ coverUrl: "https://s4.anilist.co/1.jpg#adult", bannerUrl: "https://s4.anilist.co/b.jpg#adult", metadata: { adult: true, explicitCover: true } });
  });
});

describe("requests", () => {
  it("asks for all-ages titles only unless 18+ ones are allowed", async () => {
    const sent = stub([]);
    await searchAniList("anime", "x");
    await searchAniList("anime", "x", { allowAdult: true });
    expect(sent[0]).toHaveProperty("isAdult", false);
    expect(sent[1]).not.toHaveProperty("isAdult");
  });

  it("browses a season, dropping anything 18+ that comes back", async () => {
    const sent = stub([media(), media({ id: 2, isAdult: true })]);
    expect((await browseAniListSeason("FALL", 2026, 5)).map((r) => r.sourceId)).toEqual(["1"]);
    expect(sent[0]).toEqual({ season: "FALL", seasonYear: 2026, perPage: 5 });
  });
});

describe("animeSeasonOf", () => {
  it.each([["2026-01-01", "WINTER"], ["2026-06-30", "SPRING"], ["2026-07-01", "SUMMER"], ["2026-12-31", "FALL"]])("%s is %s", (d, season) => {
    expect(animeSeasonOf(new Date(d))).toEqual({ season, year: 2026 });
  });
});
