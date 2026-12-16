import { describe, expect, it } from "vitest";
import { localTitles } from "./titles";

const mha = { id: "1", title: "My Hero Academia", titleNative: "僕のヒーローアカデミア" };

describe("localTitles", () => {
  it("swaps the names in Japanese, at any depth, and leaves the original alone", () => {
    const data = { rows: [{ mediaItem: { ...mha, slug: "my-hero-academia" } }], byId: new Map([["1", mha]]) };
    const out = localTitles("ja", data);
    expect(out.rows[0].mediaItem).toEqual({ id: "1", slug: "my-hero-academia", title: "僕のヒーローアカデミア", titleNative: "My Hero Academia" });
    expect(out.byId.get("1")?.title).toBe("僕のヒーローアカデミア");
    expect(data.rows[0].mediaItem.title).toBe("My Hero Academia");
  });

  it("changes nothing in English", () => {
    expect(localTitles("en", mha)).toBe(mha);
  });

  it("keeps a title with no Japanese name, or already in Japanese", () => {
    const rows = [{ title: "Norwegian Wood", titleNative: null }, { title: "Solo Leveling", titleNative: "나 혼자만 레벨업" }, { title: "十二歳", titleNative: "十二歳（新装版）" }];
    expect(localTitles("ja", rows)).toEqual(rows);
  });

  it("leaves dates, sets and source details as they are", () => {
    const row = { at: new Date(0), keys: new Set(["a"]), metadata: { title: "x", titleNative: "日本語" } };
    const out = localTitles("ja", row);
    expect(out.at).toBe(row.at);
    expect(out.keys).toBe(row.keys);
    expect(out.metadata).toBe(row.metadata);
  });
});
