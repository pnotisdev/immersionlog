import { describe, expect, it } from "vitest";
import { activeChips, DEFAULT_FILTERS, discoverHref, filtersToQuery, parseFilters } from "./discover-filters";

describe("parseFilters", () => {
  it("round-trips through its canonical query string", () => {
    const q = "q=%E3%82%88%E3%81%A4%E3%81%B0&minDiff=1&maxDiff=2.5&length=short&tags=Romance%2CSlice+of+Life&excludeTags=Gore&hideOwned=1&voiced=full&vnLength=2&platform=win&tech=ADV&sort=easiest&page=3";
    const f = parseFilters("visual_novel", new URLSearchParams(q));
    expect(f).toMatchObject({ q: "よつば", minDiff: 1, maxDiff: 2.5, length: "short", tags: ["Romance", "Slice of Life"], excludeTags: ["Gore"], hideOwned: true, voiced: "full", vnLength: 2, platform: "win", tech: ["ADV"], sort: "easiest", page: 3 });
    expect(parseFilters("visual_novel", new URLSearchParams(filtersToQuery(f)))).toEqual(f);
  });

  it("falls back to defaults on nonsense and swaps a reversed range", () => {
    expect(parseFilters("anime", { minDiff: "abc", sort: "drop table", page: "-4", season: "2026-MONSOON", nsfw: "yes" })).toEqual(DEFAULT_FILTERS);
    expect(parseFilters("anime", { minDiff: "4", maxDiff: "2" })).toMatchObject({ minDiff: 2, maxDiff: 4 });
  });

  it("ignores another medium's facets", () => {
    expect(parseFilters("manga", { voiced: "full", maxSpeechSpeed: "280", webNovel: "only", sort: "slowest_speech" })).toEqual(DEFAULT_FILTERS);
  });
});

describe("links and chips", () => {
  it("leaves defaults out of the URL", () => {
    expect(discoverHref("anime", DEFAULT_FILTERS)).toBe("/discover/anime");
    expect(discoverHref("visual_novel", { voiced: "full" })).toBe("/discover/visual_novel?voiced=full");
  });

  it("gives one chip per filter that removes only that one and goes back to page 1", () => {
    const f = parseFilters("anime", { tags: "Comedy,School", maxDiff: "1.8", page: "4" });
    const chips = activeChips(f);
    expect(chips.map((c) => c.label)).toEqual(["Difficulty up to 1.8", "Comedy", "School"]);
    expect(chips[1].without).toMatchObject({ tags: ["School"], maxDiff: 1.8, page: 1 });
  });
});
