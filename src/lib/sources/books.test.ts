import { describe, expect, it } from "vitest";
import { bookScore, mergeBooks } from "./books";
import { isbn13 } from "./ndl";
import type { SearchResult } from "./types";

const book = (title: string, author = "", extra: Partial<SearchResult> = {}): SearchResult => ({
  source: "ndl",
  sourceId: title + author,
  mediaType: "book",
  title,
  titleNative: null,
  coverUrl: null,
  bannerUrl: null,
  year: null,
  description: null,
  externalUrl: null,
  totalAmount: null,
  totalUnit: null,
  metadata: { authors: author ? [author] : [] },
  ...extra,
});
const titles = (q: string, ...lists: SearchResult[][]) => mergeBooks(q, lists).map((r) => r.title);

describe("mergeBooks", () => {
  it("puts the book itself first and drops ones that only mention it", () => {
    const ndl = [book("アーネスト・ヘミングウェイ : 21世紀から読む作家の地平"), book("あした天気に十二歳", "薫くみこ"), book("十二歳の合い言葉", "薫くみこ"), book("十二歳", "椰月美智子")];
    expect(titles("十二歳", ndl)).toEqual(["十二歳", "十二歳の合い言葉", "あした天気に十二歳"]);
  });

  it("shows one edition per book, with a cover when any has one", () => {
    const merged = mergeBooks("十二歳", [[book("十二歳", "椰月 美智子 著")], [book("十二歳", "椰月美智子", { source: "google_books", coverUrl: "https://x/y.jpg" })]]);
    expect(merged).toHaveLength(1);
    expect(merged[0].coverUrl).not.toBeNull();
  });

  it("recognises a book Jiten lists under its romaji title", () => {
    const merged = mergeBooks("コンビニ人間", [[book("Konbini Ningen", "", { source: "jiten", titleNative: "コンビニ人間", coverUrl: "https://j/1.jpg" })], [book("コンビニ人間", "村田沙耶香", { source: "google_books", coverUrl: "https://g/1.jpg" })]]);
    expect(merged.map((r) => r.source)).toEqual(["google_books"]);
  });

  it("marks erotic fiction as 18+ and leaves out any that involves a child", () => {
    const merged = mergeBooks("三十二歳", [[book("綾香三十二歳 牝猫"), book("三十二歳の春")]]);
    expect(merged.find((r) => r.title.includes("牝"))?.metadata?.adult).toBe(true);
    expect(merged.find((r) => r.title === "三十二歳の春")?.metadata?.adult).toBeUndefined();
    expect(titles("十二歳", [book("十二歳羞恥の部屋"), book("十二歳")])).toEqual(["十二歳"]);
  });

  it("keeps different books that share a title", () => {
    expect(mergeBooks("告白", [[book("告白", "湊かなえ"), book("告白", "町田康")]])).toHaveLength(2);
  });

  it("finds a book by title and author, and an author's books by name", () => {
    expect(titles("十二歳 椰月美智子", [book("文蔵 2014.5", "椰月美智子"), book("十二歳", "椰月美智子")])[0]).toBe("十二歳");
    expect(titles("村田沙耶香", [book("コンビニ人間", "村田沙耶香"), book("関係ない本", "別の人")])).toEqual(["コンビニ人間"]);
  });

  it("ranks serial chapters sold one by one below the book", () => {
    expect(bookScore("十二歳", book("十二歳 第15話 【単話版】"))).toBeLessThan(bookScore("十二歳", book("さよ : 十二歳の刺客")));
  });

  it("still shows loose matches when there is nothing else", () => {
    expect(titles("ほげ", [book("ふが")])).toEqual(["ふが"]);
  });
});

describe("isbn13", () => {
  it("converts the ten-digit numbers of older books", () => {
    expect(isbn13("4-591-02234-X")).toBe("9784591022344");
    expect(isbn13("978-4-06-275928-1")).toBe("9784062759281");
    expect(isbn13("4-591")).toBeNull();
  });
});
