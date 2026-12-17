import { describe, expect, it } from "vitest";
import { parseLibrarySort, sortLibrary } from "./library-sort";

const row = (title: string, rating: number | null, progress: number, total: number | null) => ({
  rating,
  progress,
  progressUnit: "chapters",
  mediaItem: { title, totalAmount: total, totalUnit: total ? "chapters" : null },
});

const rows = [row("Yotsuba", 8, 10, 100), row("akira", null, 5, 10), row("Monster", 10, 0, null), row("Berserk", 8, 90, 100)];
const titles = (r: typeof rows) => r.map((x) => x.mediaItem.title);

describe("sortLibrary", () => {
  it("keeps the incoming order for recent", () => {
    expect(titles(sortLibrary(rows, "recent"))).toEqual(["Yotsuba", "akira", "Monster", "Berserk"]);
  });
  it("sorts titles ignoring case", () => {
    expect(titles(sortLibrary(rows, "title"))).toEqual(["akira", "Berserk", "Monster", "Yotsuba"]);
  });
  it("puts the highest rating first, ties in place, unrated last", () => {
    expect(titles(sortLibrary(rows, "rating"))).toEqual(["Monster", "Yotsuba", "Berserk", "akira"]);
  });
  it("puts the furthest along first and titles with no total last", () => {
    expect(titles(sortLibrary(rows, "progress"))).toEqual(["Berserk", "akira", "Yotsuba", "Monster"]);
  });
  it("falls back to recent for unknown values", () => {
    expect(parseLibrarySort("nope")).toBe("recent");
    expect(parseLibrarySort("rating")).toBe("rating");
  });
});
