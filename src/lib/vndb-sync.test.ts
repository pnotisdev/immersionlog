import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import type { Db } from "@/db";
import * as schema from "@/db/schema";
import { migratedDb } from "./jiten-test-helpers";
import { VndbHttpError, type VndbTransport } from "./sources/vndb";
import { getVnForItem } from "./vndb-catalog";
import { pacedTransport, parseVndbSyncArgs, runVndbSync } from "./vndb-sync";

const apiVn = (id: string) => ({ id, title: `VN ${id}`, alttitle: null, olang: "ja", released: "2010", description: null, rating: 80, votecount: 10, image: { url: `https://t.vndb.org/${id}.jpg`, sexual: 0, violence: 0 }, length: 2, length_minutes: 300 });

/** v1 is all-ages; everything else only has an 18+ release. */
function fakeVndb(top: string[]) {
  const calls: { endpoint: string; ids: string[] }[] = [];
  const idsIn = (f: unknown): string[] => [...JSON.stringify(f).matchAll(/"(v\d+)"/g)].map((m) => m[1]);
  const transport: VndbTransport = {
    async post<T>(endpoint: "vn" | "release", body: Record<string, unknown>) {
      if (endpoint === "vn" && body.fields === "id") return { results: top.map((id) => ({ id })) as T[], more: false };
      const ids = idsIn(body.filters);
      calls.push({ endpoint, ids });
      const results = endpoint === "vn" ? ids.filter((id) => id !== "v404").map(apiVn) : ids.map((id) => ({ id: `r${id}`, vns: [{ id, rtype: "complete" }], platforms: ["win"], minage: id === "v1" ? 12 : 18, has_ero: id !== "v1", voiced: 4 }));
      return { results: results as T[], more: false };
    },
  };
  return { transport, calls };
}

let db: Db;
const opts = { ...parseVndbSyncArgs([]), delayMs: 0, top: 2, batch: 2 };

beforeAll(async () => {
  db = await migratedDb();
  await db.insert(schema.jitenDecks).values({ deckId: 1, mediaType: 7, originalTitle: "x" });
  await db.insert(schema.jitenDeckLinks).values({ deckId: 1, linkType: 2, source: "vndb", sourceId: "v404", url: "https://vndb.org/v404" });
  await db.insert(schema.mediaItems).values({ id: "00000000-0000-4000-8000-000000000001", type: "visual_novel", title: "Old", source: "vndb", sourceId: "v2", coverUrl: "https://t.vndb.org/old.jpg", metadata: { jiten: { deckId: 1 }, links: { jiten: "https://jiten.moe/1" } } });
  const [list] = await db.insert(schema.mediaLists).values({ slug: "l", userId: "u1", title: "L", itemCount: 1 }).returning();
  await db.insert(schema.mediaListItems).values({ listId: list.id, mediaItemId: "00000000-0000-4000-8000-000000000001", position: 0 });
}, 60_000);

describe("runVndbSync", () => {
  it("mirrors linked, added and most-voted VNs, refreshes their items and flags lists that now hold an 18+ title", async () => {
    const { transport } = fakeVndb(["v1", "v2"]);
    const report = await runVndbSync(db, opts, { transport });
    expect(report).toMatchObject({ candidates: 3, stale: 3, fetched: 2, missing: 1, mediaItems: 1, aborted: false });
    const rows = await db.select().from(schema.vndbVns).orderBy(schema.vndbVns.vndbId);
    expect(rows.map((r) => [r.vndbId, r.isAdult, r.voicedLevel, r.platforms])).toEqual([["v1", false, 4, ["win"]], ["v2", true, 4, ["win"]]]);

    const item = (await db.query.mediaItems.findFirst({ where: eq(schema.mediaItems.sourceId, "v2") }))!;
    expect(item.metadata).toMatchObject({ adult: true, explicitCover: false, voiced: true, jiten: { deckId: 1 }, links: { jiten: "https://jiten.moe/1" } });
    expect(item.coverUrl).toBe("https://t.vndb.org/v2.jpg#r18");
    expect((await db.select().from(schema.mediaLists))[0].isNsfw).toBe(true);
    expect((await getVnForItem(item, db))?.vndbId).toBe("v2");
  });

  it("skips fresh rows next time, and refetches them when asked", async () => {
    const again = fakeVndb(["v1", "v2"]);
    expect(await runVndbSync(db, opts, { transport: again.transport })).toMatchObject({ stale: 1, fetched: 0 });
    expect(await runVndbSync(db, { ...opts, maxAgeDays: 0 }, { transport: again.transport })).toMatchObject({ stale: 3, fetched: 2 });
  });

  it("writes nothing on a dry run", async () => {
    await db.delete(schema.vndbVns);
    await runVndbSync(db, { ...opts, dryRun: true }, { transport: fakeVndb(["v1"]).transport });
    expect(await db.$count(schema.vndbVns)).toBe(0);
  });
});

describe("pacedTransport", () => {
  it("waits between requests and backs off on 429 and 5xx, but not on other errors", async () => {
    const waits: number[] = [];
    const script: (number | null)[] = [null, 429, 503, null, 400];
    const inner: VndbTransport = {
      async post() {
        const status = script.shift();
        if (status) throw new VndbHttpError(status, status === 429 ? 7000 : null);
        return { results: [], more: false };
      },
    };
    const paced = pacedTransport(500, { inner, sleep: async (ms) => void waits.push(ms) });
    await paced.post("vn", {});
    await paced.post("vn", {});
    expect(waits).toEqual([500, 7000, 2000]);
    await expect(paced.post("vn", {})).rejects.toThrow("400");
  });
});

describe("parseVndbSyncArgs", () => {
  it("reads options and refuses bad ones", () => {
    expect(parseVndbSyncArgs(["--max-age-days", "3", "--batch=100", "--no-media-items"])).toMatchObject({ maxAgeDays: 3, batch: 100, refreshMediaItems: false, delayMs: 500 });
    expect(() => parseVndbSyncArgs(["--batch", "500"])).toThrow();
    expect(() => parseVndbSyncArgs(["--nope"])).toThrow();
  });
});
