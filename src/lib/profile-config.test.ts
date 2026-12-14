import { describe, expect, it } from "vitest";
import { DEFAULT_PROFILE_SECTIONS, resolveProfileSections, sanitizeProfileConfig } from "./profile-config";

describe("sanitizeProfileConfig", () => {
  it("normalizes valid customization fields and drops invalid or out-of-range values", () => {
    const uuid1 = "0381acba-5577-4bc8-8839-1145e70904c1";
    const uuid2 = "4d674a3a-4e87-41ea-8543-f41f30833fff";
    const cleaned = sanitizeProfileConfig({
      accent: "sakura",
      tagline: "  Reading   visual novels  ",
      jlptLevel: "N2",
      jlptTarget: "N1",
      learningSince: "2022",
      focusTags: ["Anime", "InvalidTag", "Visual Novels", "Manga", "Games"],
      favorites: [uuid1.toUpperCase(), "not-a-uuid", uuid1, uuid2],
      favoritesLayout: "grid3x3",
      bannerPosition: "top",
      pinnedPostId: uuid2.toUpperCase(),
      sections: { heatmap: false, highlights: "yes" },
    });

    expect(cleaned).toEqual({
      accent: "sakura",
      tagline: "Reading visual novels",
      jlptLevel: "N2",
      jlptTarget: "N1",
      learningSince: 2022,
      focusTags: ["Anime", "Visual Novels", "Manga"],
      favorites: [uuid1, uuid2],
      favoritesLayout: "grid3x3",
      bannerPosition: "top",
      pinnedPostId: uuid2,
      sections: { heatmap: false },
    });

    expect(resolveProfileSections(cleaned)).toEqual({
      ...DEFAULT_PROFILE_SECTIONS,
      heatmap: false,
    });
  });

  it("returns empty config for malformed input", () => {
    expect(sanitizeProfileConfig(null)).toEqual({});
    expect(sanitizeProfileConfig("bad")).toEqual({});
    expect(sanitizeProfileConfig({ accent: "neon-purple", learningSince: 1800, jlptTarget: "Native" })).toEqual({});
  });
});
