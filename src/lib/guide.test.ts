import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { MEDIA_TYPES } from "@/db/schema";
import { GUIDE_CHAPTERS } from "./guide";
import {
  finderMediaType,
  GUIDE_ANIME,
  GUIDE_BOOKS,
  GUIDE_FILMS,
  GUIDE_GAMES,
  GUIDE_MANGA,
  GUIDE_VISUAL_NOVELS,
  guideFinderItems,
  type FinderMedium,
} from "./guide-media";

const GUIDE_DIR = join(process.cwd(), "src/app/(profile)/guide");

const LEGACY_SUBCHAPTERS = [
  "kana",
  "vocabulary",
  "kanji",
  "grammar",
  "what-to-watch-and-read",
  "immersion",
  "routine",
  "natural-japanese",
  "speaking",
  "traps",
  "intermediate",
  "upper-intermediate",
  "advanced",
];

describe("guide structure", () => {
  it("has a page for every chapter, with an anchor for every listed section", () => {
    for (const ch of GUIDE_CHAPTERS) {
      const pagePath = join(GUIDE_DIR, ch.slug, "page.tsx");
      expect(existsSync(pagePath), `missing page for ${ch.slug}`).toBe(true);
      const src = readFileSync(pagePath, "utf8");
      for (const s of ch.sections) {
        expect(src, `${ch.slug} missing section id="${s.id}"`).toContain(`id="${s.id}"`);
      }
    }
  });

  it("links only to /guide sections that exist", () => {
    const validAnchors = new Set(GUIDE_CHAPTERS[0]?.sections.map((s) => s.id) ?? []);
    const src = readFileSync(join(GUIDE_DIR, "page.tsx"), "utf8");
    const matches = src.matchAll(/href="\/guide(?:#([a-z0-9-]+))?"/g);
    for (const m of matches) {
      if (m[1]) {
        expect(validAnchors.has(m[1]), `broken /guide#${m[1]} link in guide/page.tsx`).toBe(true);
      }
    }
  });

  it("permanently redirects all legacy guide subchapters to /guide", () => {
    for (const slug of LEGACY_SUBCHAPTERS) {
      const pagePath = join(GUIDE_DIR, slug, "page.tsx");
      expect(existsSync(pagePath), `missing redirect page for ${slug}`).toBe(true);
      const src = readFileSync(pagePath, "utf8");
      expect(src, `${slug} should call permanentRedirect("/guide")`).toMatch(/permanentRedirect\("\/guide(?:#[a-z0-9-]+)?"\)/);
    }
  });
});

describe("guide media recommendations", () => {
  it("keeps finder recommendations cleanly shaped and pointing to /guide#find", () => {
    const lists = [GUIDE_ANIME, GUIDE_MANGA, GUIDE_VISUAL_NOVELS, GUIDE_BOOKS, GUIDE_GAMES, GUIDE_FILMS];
    for (const list of lists) {
      expect(list.length).toBeGreaterThan(0);
      for (const item of list) {
        expect(item.ja.length).toBeGreaterThan(0);
        expect(item.en.length).toBeGreaterThan(0);
        expect(item.note.length).toBeGreaterThan(0);
        expect(item.note).not.toContain("—");
      }
    }
    const finder = guideFinderItems();
    expect(finder.length).toBeGreaterThan(0);
    for (const m of finder) {
      expect(m.href).toBe("/guide#find");
      if (m.medium === "Visual novel") {
        expect(m.vndb).toMatch(/^v\d+$/);
      }
    }
  });

  it("maps every finder medium to a valid schema MediaType", () => {
    const mediums: FinderMedium[] = ["Anime", "Film", "Drama", "Manga", "Book", "Visual novel", "Game"];
    for (const medium of mediums) {
      expect(MEDIA_TYPES).toContain(finderMediaType(medium));
    }
  });
});
