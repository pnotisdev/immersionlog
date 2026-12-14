import { describe, expect, it } from "vitest";
import { classifyLengthBand, extractTitleTags, isVoicedMetadata } from "./titles-filters";

describe("classifyLengthBand", () => {
  it("classifies movies and one-shots as short", () => {
    expect(classifyLengthBand({ type: "movie" })).toBe("short");
    expect(classifyLengthBand({ type: "manga", format: "ONE_SHOT" })).toBe("short");
  });

  it("classifies by character count cleanly", () => {
    expect(classifyLengthBand({ type: "light_novel", characterCount: 32_000 })).toBe("short");
    expect(classifyLengthBand({ type: "visual_novel", characterCount: 150_000 })).toBe("medium");
    expect(classifyLengthBand({ type: "visual_novel", characterCount: 1_200_000 })).toBe("epic");
  });

  it("falls back cleanly to episode/volume/playtime counts", () => {
    expect(classifyLengthBand({ type: "anime", totalAmount: 12, totalUnit: "episodes" })).toBe("medium");
    expect(classifyLengthBand({ type: "anime", totalAmount: 64, totalUnit: "episodes" })).toBe("epic");
    expect(classifyLengthBand({ type: "visual_novel", lengthMinutes: 90 })).toBe("short");
    expect(classifyLengthBand({ type: "visual_novel", lengthMinutes: 2400 })).toBe("epic");
  });
});

describe("extractTitleTags", () => {
  it("collects and deduplicates genres and tags from structured metadata and details", () => {
    const tags = extractTitleTags({
      genres: ["Slice of Life", "Drama"],
      tags: ["drama", "School"],
      details: {
        Genres: "Drama, Romance",
        Category: "日常",
      },
    });
    expect(tags).toEqual(["Slice of Life", "Drama", "School", "Romance", "日常"]);
  });
});

describe("isVoicedMetadata", () => {
  it("detects explicit voiced flags", () => {
    expect(isVoicedMetadata({ voiced: true })).toBe(true);
    expect(isVoicedMetadata({ details: { Voice: "Fully voiced (JP)" } })).toBe(true);
    expect(isVoicedMetadata({ details: { Developer: "Key" } })).toBe(false);
  });
});
