import { afterEach, describe, expect, it, vi } from "vitest";
import * as schema from "@/db/schema";
import { parseJpdbFile, upsertJpdbRows, validateJpdbRecords } from "./jpdb-import";
import { migratedDb } from "./jiten-test-helpers";

afterEach(() => vi.restoreAllMocks());

describe("offline JPDB import", () => {
  it("parses CSV with flexible headers and canonicalizes URLs", () => {
    const csv = `URL,Title,Title Native,Difficulty,Character Count,unique_words,Unique Kanji
https://jpdb.io/visual-novel/1234/steins-gate,Steins;Gate,シュタインズ・ゲート,7.5,"1,200,000",12000,2500
https://jpdb.io/anime/99/,Frieren,,,,,
`;
    const { rows, errors } = parseJpdbFile(csv, "csv");
    expect(errors).toEqual([]);
    expect(rows).toEqual([
      expect.objectContaining({ mediaType: "visual-novel", jpdbId: 1234, url: "https://jpdb.io/visual-novel/1234/steins-gate", title: "Steins;Gate", titleNative: "シュタインズ・ゲート", difficulty: 7.5, characterCount: 1_200_000, uniqueWords: 12000, uniqueKanji: 2500 }),
      expect.objectContaining({ mediaType: "anime", jpdbId: 99, url: "https://jpdb.io/anime/99", difficulty: null, characterCount: null }),
    ]);
  });

  it("validates rows and reports what it skipped", () => {
    const { rows, errors } = validateJpdbRecords([
      { url: "https://evil.example/anime/1", title: "x" },
      { url: "https://jpdb.io/anime/1" },
      { url: "https://jpdb.io/anime/2", title: "y", difficulty: "hard" },
      { url: "https://jpdb.io/anime/3", title: "z", characterCount: -5 },
      { mediaType: "light-novel", jpdbId: 4, title: "ok" },
    ]);
    expect(errors).toHaveLength(4);
    expect(rows.map((r) => r.url)).toEqual(["https://jpdb.io/light-novel/4"]);
  });

  it("accepts JSON arrays and { data: [...] }, rejects anything else", () => {
    expect(parseJpdbFile(JSON.stringify({ data: [{ url: "https://jpdb.io/anime/5", title: "a" }] }), "json").rows).toHaveLength(1);
    expect(parseJpdbFile("{}", "json").errors[0]).toMatch(/array/);
    expect(parseJpdbFile("{", "json").errors[0]).toMatch(/JSON/);
  });

  it("upserts on (media_type, jpdb_id) without any network access", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const db = await migratedDb();
    const { rows } = parseJpdbFile(JSON.stringify([{ url: "https://jpdb.io/anime/5", title: "a", difficulty: 3 }]), "json");
    await upsertJpdbRows(db, rows);
    await upsertJpdbRows(db, [{ ...rows[0], difficulty: 4 }]);
    const stored = await db.select().from(schema.jpdbDecks);
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({ mediaType: "anime", jpdbId: 5, difficulty: 4 });
    expect(fetchSpy).not.toHaveBeenCalled();
  }, 60_000);
});
