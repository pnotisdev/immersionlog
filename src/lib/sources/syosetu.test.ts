import { describe, expect, it } from "vitest";
import { ImportError } from "./types";
import { fromSyosetuNovel, parseSyosetuUrl } from "./syosetu";

describe("Syosetu", () => {
  it("parses series and chapter URLs on ncode.syosetu.com and rejects invalid paths", () => {
    expect(parseSyosetuUrl(new URL("https://ncode.syosetu.com/N9669BK/"))).toEqual({
      sourceId: "n9669bk",
      canonicalUrl: "https://ncode.syosetu.com/n9669bk/",
    });
    expect(parseSyosetuUrl(new URL("https://ncode.syosetu.com/n2267be/15/"))).toEqual({
      sourceId: "n2267be",
      canonicalUrl: "https://ncode.syosetu.com/n2267be/",
    });
    expect(parseSyosetuUrl(new URL("https://novel18.syosetu.com/n1234ab/"))).toEqual({
      sourceId: "r18:n1234ab",
      canonicalUrl: "https://novel18.syosetu.com/n1234ab/",
    });
    expect(parseSyosetuUrl(new URL("https://ncode.syosetu.com/"))).toBeNull();
    expect(parseSyosetuUrl(new URL("https://ncode.syosetu.com/novelview/infotop/ncode/n9669bk/"))).toBeNull();
  });

  it("normalizes Narou API novel fields with Japanese character counts and details", () => {
    const r = fromSyosetuNovel({
      title: "無職転生 - 異世界行ったら本気だす -",
      ncode: "N9669BK",
      writer: "理不尽な孫の手",
      story: "34歳無職の男が異世界に転生する物語。",
      general_firstup: "2012-11-22 17:00:34",
      end: 0,
      general_all_no: 286,
      length: 2_830_123,
    });
    expect(r).toMatchObject({
      source: "syosetu",
      sourceId: "n9669bk",
      mediaType: "light_novel",
      title: "無職転生 - 異世界行ったら本気だす -",
      year: 2012,
      totalAmount: 2_830_123,
      totalUnit: "characters",
      externalUrl: "https://ncode.syosetu.com/n9669bk/",
    });
    expect(r.metadata).toMatchObject({
      language: "ja",
      authors: ["理不尽な孫の手"],
      chapters: 286,
      characterCount: 2_830_123,
      details: {
        Author: "理不尽な孫の手",
        Characters: "2,830,123",
        Chapters: "286",
        Status: "Completed",
        Published: "2012-11-22",
      },
    });
  });

  it("falls back to chapters when character length is zero and keeps book hint", () => {
    const r = fromSyosetuNovel(
      { title: "連載中の作品", ncode: "n0001aa", end: 1, general_all_no: 12, length: 0 },
      "book",
    );
    expect(r.mediaType).toBe("book");
    expect(r.totalAmount).toBe(12);
    expect(r.totalUnit).toBe("chapters");
    expect((r.metadata?.details as Record<string, string>)?.Status).toBe("Ongoing");
  });

  it("rejects malformed entries without title/ncode", () => {
    expect(() => fromSyosetuNovel({ title: "", ncode: "bad" })).toThrow(ImportError);
  });
});
