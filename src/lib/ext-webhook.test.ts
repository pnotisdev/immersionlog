import { describe, expect, it } from "vitest";
import { cleanMediaTitle, formatWebhookNotes, inferMediaTypeFromTool, matchLibraryByTitle, mergeWebhookNotes } from "./ext-webhook";

describe("cleanMediaTitle", () => {
  it("strips fansub tags, quality tags, and video extensions", () => {
    expect(cleanMediaTitle("[SubsPlease] Sousou no Frieren - 12 (1080p) [ABCDEF01].mkv")).toBe("Sousou no Frieren - 12");
    expect(cleanMediaTitle("Bocchi_the_Rock_01.mp4")).toBe("Bocchi the Rock 01");
  });

  it("strips streaming and reader suffixes", () => {
    expect(cleanMediaTitle("先輩はおとこのこ 第1話 - YouTube")).toBe("先輩はおとこのこ 第1話");
    expect(cleanMediaTitle("Netflix | Violet Evergarden")).toBe("Violet Evergarden");
    expect(cleanMediaTitle("コンビニ人間 | ッツ Ebook Reader")).toBe("コンビニ人間");
  });
});

describe("inferMediaTypeFromTool", () => {
  it("infers media types from URLs first, then tool defaults", () => {
    expect(inferMediaTypeFromTool("extension", "https://www.youtube.com/watch?v=abc")).toBe("youtube");
    expect(inferMediaTypeFromTool("extension", "https://www.netflix.com/watch/123")).toBe("anime");
    expect(inferMediaTypeFromTool("extension", "https://ncode.syosetu.com/n9669bk/")).toBe("light_novel");
    expect(inferMediaTypeFromTool("extension", "https://mangadex.org/title/abc")).toBe("manga");
    expect(inferMediaTypeFromTool("mpv")).toBe("anime");
    expect(inferMediaTypeFromTool("ttsu")).toBe("book");
    expect(inferMediaTypeFromTool("mokuro")).toBe("manga");
  });
});

describe("formatWebhookNotes", () => {
  it("formats tool name and Yomitan lookup metrics cleanly", () => {
    expect(formatWebhookNotes({ tool: "mpv", durationSeconds: 1440 })).toBe("Auto-tracked via mpv");
    expect(formatWebhookNotes({ tool: "ttsu", lookups: 18, durationSeconds: 1800, notes: "Chapter 3" })).toBe(
      "Chapter 3 · Auto-tracked via Ttsu Reader · 18 lookups (0.6/min)",
    );
  });
});

describe("matchLibraryByTitle", () => {
  const library = [
    { mediaItemId: "id-frieren", title: "Frieren: Beyond Journey's End", titleNative: "葬送のフリーレン" },
    { mediaItemId: "id-yotsuba", title: "Yotsuba&!", titleNative: "よつばと！" },
  ];

  it("matches exact English and native titles cleanly", () => {
    expect(matchLibraryByTitle("葬送のフリーレン - YouTube", library)).toBe("id-frieren");
    expect(matchLibraryByTitle("yotsuba&!", library)).toBe("id-yotsuba");
  });

  it("matches normalized fansub titles with trailing episode numbers", () => {
    expect(matchLibraryByTitle("[SubsPlease] 葬送のフリーレン - 08 (1080p).mkv", library)).toBe("id-frieren");
    expect(matchLibraryByTitle("Unknown Show", library)).toBeNull();
  });
});

describe("mergeWebhookNotes", () => {
  const ext = "Auto-tracked via Browser Extension";
  it("joins two pieces from one tool and adds up their lookups", () => {
    expect(mergeWebhookNotes(ext, ext, 120)).toBe(ext);
    expect(mergeWebhookNotes(`${ext} · 2 lookups (2.0/min)`, `${ext} · 1 lookup (1.0/min)`, 180)).toBe(`${ext} · 3 lookups (1.0/min)`);
    expect(mergeWebhookNotes("Chapter 3 · Auto-tracked via Ttsu Reader", "Chapter 3 · Auto-tracked via Ttsu Reader · 4 lookups (0.5/min)", 600)).toBe(
      "Chapter 3 · Auto-tracked via Ttsu Reader · 4 lookups (0.4/min)",
    );
  });

  it("won't join other tools, hand-written notes, or sessions logged by hand", () => {
    expect(mergeWebhookNotes(ext, "Auto-tracked via mpv", 120)).toBeNull();
    expect(mergeWebhookNotes(`Chapter 2 · ${ext}`, `Chapter 3 · ${ext}`, 120)).toBeNull();
    expect(mergeWebhookNotes(null, ext, 120)).toBeNull();
    expect(mergeWebhookNotes("Watched with friends", ext, 120)).toBeNull();
  });
});
