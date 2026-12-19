import { describe, expect, it } from "vitest";
import { matchListRefs, type ListRowRef } from "./list-refs";

const row = (over: Partial<ListRowRef>): ListRowRef => ({
  mediaItemId: "00000000-0000-4000-8000-000000000001",
  type: "anime",
  source: "anilist",
  sourceId: "1",
  title: "Title",
  titleNative: null,
  metadata: null,
  ...over,
});

const rows = [
  row({ mediaItemId: "11111111-1111-4111-8111-111111111111", type: "book", source: "google_books", sourceId: "sA-fPgAACAAJ", title: "Juuni-sai", titleNative: "十二歳" }),
  row({ mediaItemId: "22222222-2222-4222-8222-222222222222", type: "visual_novel", source: "vndb", sourceId: "v11", title: "Clockwork Ley-Line" }),
  row({ mediaItemId: "33333333-3333-4333-8333-333333333333", source: "anilist", sourceId: "154587", title: "Frieren", metadata: { jiten: { deckId: 900, parentDeckId: 77 } } }),
  row({ mediaItemId: "44444444-4444-4444-8444-444444444444", source: "anilist", sourceId: "5", title: "Twins" }),
  row({ mediaItemId: "55555555-5555-4555-8555-555555555555", source: "tmdb", sourceId: "tv:9", type: "series", title: "Twins" }),
];

describe("matchListRefs", () => {
  it("finds titles by the keys they were added with, ids and exact names", () => {
    const { found, unmatched } = matchListRefs(
      ["book:google_books:sA-fPgAACAAJ", "vndb:v11", "v11", "deck:77", "deck:900", "33333333-3333-4333-8333-333333333333", "十 二 歳", "frieren"],
      rows,
    );
    expect(unmatched).toEqual([]);
    expect(found.get("book:google_books:sA-fPgAACAAJ")).toBe(rows[0].mediaItemId);
    expect(found.get("v11")).toBe(rows[1].mediaItemId);
    expect(found.get("deck:77")).toBe(rows[2].mediaItemId);
    expect(found.get("十 二 歳")).toBe(rows[0].mediaItemId);
    expect(found.get("frieren")).toBe(rows[2].mediaItemId);
  });

  it("calls a shared name ambiguous and leaves the unknown unmatched", () => {
    const { unmatched } = matchListRefs(["Twins", "deck:1"], rows);
    expect(unmatched).toEqual([{ ref: "Twins", ambiguous: ["Twins", "Twins"] }, { ref: "deck:1" }]);
  });
});
