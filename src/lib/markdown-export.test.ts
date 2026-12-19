import { describe, expect, it } from "vitest";
import { libraryMarkdown, listMarkdown, mdText } from "./markdown-export";

describe("mdText", () => {
  it("escapes Markdown syntax and keeps Japanese as it is", () => {
    expect(mdText("[click](http://x) *bold* <b>")).toBe("\\[click\\](http://x) \\*bold\\* \\<b\\>");
    expect(mdText("最近雇ったメイドが怪しい")).toBe("最近雇ったメイドが怪しい");
  });
});

describe("libraryMarkdown", () => {
  it("groups by status with progress, rating and notes", () => {
    const md = libraryMarkdown(
      [
        { title: "Frieren", url: "https://x/media/frieren", type: "anime", status: "active", progress: 5, progressUnit: "episodes", totalAmount: 28, totalUnit: "episodes", rating: null, startedAt: "2026-12-01", finishedAt: null, notes: "Slow and lovely\nsecond line" },
        { title: "Yotsuba", url: "https://x/media/yotsuba", type: "manga", status: "finished", progress: 15, progressUnit: "volumes", totalAmount: 15, totalUnit: "volumes", rating: 9, startedAt: null, finishedAt: "2026-11-30", notes: null },
      ],
      { name: "Mika", date: "2026-12-19" },
    );
    expect(md).toContain("## In progress (1)\n\n- [Frieren](https://x/media/frieren) · Anime · 5/28 episodes · started 2026-12-01\n  > Slow and lovely\n  > second line");
    expect(md).toContain("## Finished (1)\n\n- [Yotsuba](https://x/media/yotsuba) · Manga · 15/15 volumes · 9/10 · finished 2026-11-30");
    expect(md.indexOf("In progress")).toBeLessThan(md.indexOf("Finished"));
  });
});

describe("listMarkdown", () => {
  it("numbers a ranked list and puts notes under their title", () => {
    const md = listMarkdown(
      { title: "Phase 1", description: "Easy start", url: "https://x/lists/p1", owner: "Mika", ranked: true },
      [
        { title: "Frieren", titleNative: "葬送のフリーレン", url: "https://x/titles/frieren", type: "anime", year: 2023, note: "Jiten 0.40", status: "active" },
        { title: "Yotsuba", titleNative: null, url: "https://x/titles/yotsuba", type: "manga", year: null, note: null },
      ],
    );
    expect(md).toContain("# [Phase 1](https://x/lists/p1)");
    expect(md).toContain("> Easy start");
    expect(md).toContain("1. [Frieren](https://x/titles/frieren) (葬送のフリーレン) · Anime · 2023 · you: In progress\n   > Jiten 0.40\n2. [Yotsuba](https://x/titles/yotsuba) · Manga");
  });
});

describe("listMarkdown sections", () => {
  it("writes a heading where each section starts", () => {
    const md = listMarkdown({ title: "Phases", description: null, url: "https://x/lists/phases", owner: "Mika", ranked: false }, [
      { title: "A", titleNative: null, url: "https://x/a", type: "anime", year: null, note: null, section: "Phase 1" },
      { title: "B", titleNative: null, url: "https://x/b", type: "anime", year: null, note: null },
      { title: "C", titleNative: null, url: "https://x/c", type: "manga", year: null, note: null, section: "Phase *2*" },
    ]);
    expect(md).toContain("## Phase 1\n\n- [A](https://x/a) · Anime\n- [B](https://x/b) · Anime\n\n## Phase \\*2\\*\n\n- [C](https://x/c) · Manga\n");
  });
});
