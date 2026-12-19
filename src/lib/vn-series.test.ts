import { describe, expect, it } from "vitest";
import { vnSeries } from "./vn-series";

const rel = (id: string, relation: string, official = true) => ({ id, title: id, relation, official });

// A four-season run (v1 → v2 → v3 → v4) with a fandisc and a fan sequel hanging off it.
const db = new Map([
  ["v1", { vndbId: "v1", released: "2014-11-27", relations: [rel("v2", "seq"), rel("v9", "fan")] }],
  ["v2", { vndbId: "v2", released: "2015-08-27", relations: [rel("v1", "preq"), rel("v3", "seq")] }],
  ["v3", { vndbId: "v3", released: "2016-04-28", relations: [rel("v2", "preq"), rel("v4", "seq"), rel("v8", "seq", false)] }],
  ["v4", { vndbId: "v4", released: "2016-12-08", relations: [rel("v3", "preq")] }],
]);
const load = async (ids: string[]) => new Map(ids.flatMap((id) => (db.has(id) ? [[id, db.get(id)!] as const] : [])));

describe("vnSeries", () => {
  it("finds every part from any one of them, in release order", async () => {
    expect(await vnSeries("v3", load)).toEqual(["v1", "v2", "v3", "v4"]);
    expect(await vnSeries("v1", load)).toEqual(["v1", "v2", "v3", "v4"]);
  });

  it("leaves out fandiscs and unofficial sequels", async () => {
    expect(await vnSeries("v2", load)).not.toContain("v9");
    expect(await vnSeries("v2", load)).not.toContain("v8");
  });

  it("is just the title itself when it has no sequels, and stops at the cap", async () => {
    expect(await vnSeries("v7", load)).toEqual(["v7"]);
    expect(await vnSeries("v1", load, 2)).toEqual(["v1", "v2"]);
  });
});
