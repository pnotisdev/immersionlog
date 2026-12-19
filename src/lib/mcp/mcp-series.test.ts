/** add_to_list's whole_series: one part of a visual novel brings the rest of its run, in order. */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { beforeAll, describe, expect, it, vi } from "vitest";
import * as schema from "@/db/schema";
import { migratedDb } from "../jiten-test-helpers";

const holder = vi.hoisted(() => ({ db: null as unknown as Record<PropertyKey, unknown> }));
vi.mock("@/db", async () => ({
  schema: await vi.importActual("@/db/schema"),
  db: new Proxy({}, { get: (_t, p) => { const v = holder.db[p]; return typeof v === "function" ? v.bind(holder.db) : v; } }),
}));
vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("no network in tools"); }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

const { buildMcpServer } = await import("../mcp-tools");

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;

async function connect() {
  const server = buildMcpServer({ grantId: "g", clientId: "c", scopes: ["read", "lists"], user: { id: "u1", name: "u1", username: "u1", timezone: "UTC" } });
  const client = new Client({ name: "test", version: "1" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(a), client.connect(b)]);
  return async (name: string, args: Record<string, unknown>): Promise<Json> => {
    const res = (await client.callTool({ name, arguments: args })) as { isError?: boolean; content: { text: string }[] };
    if (res.isError) throw new Error(res.content[0].text);
    return JSON.parse(res.content[0].text);
  };
}

const rel = (id: string, relation: string) => ({ id, title: id, relation, official: true });
const SEASONS = [
  { id: "v101", title: "Season Spring", released: "2014-11-27", relations: [rel("v102", "seq"), rel("v199", "fan")] },
  { id: "v102", title: "Season Summer", released: "2015-08-27", relations: [rel("v101", "preq"), rel("v103", "seq")] },
  { id: "v103", title: "Season Autumn", released: "2016-04-28", relations: [rel("v102", "preq")] },
  { id: "v199", title: "Season Fandisc", released: "2017-01-01", relations: [rel("v101", "orig")] },
];

beforeAll(async () => {
  const db = await migratedDb();
  holder.db = db as unknown as Record<PropertyKey, unknown>;
  for (const s of SEASONS) {
    await db.insert(schema.vndbVns).values({ vndbId: s.id, title: s.title, olang: "ja", released: s.released, relations: s.relations });
    await db.insert(schema.mediaItems).values({ type: "visual_novel", source: "vndb", sourceId: s.id, title: s.title });
  }
  await db.insert(schema.mediaItems).values({ type: "visual_novel", source: "vndb", sourceId: "v300", title: "Standalone" });
  await db.insert(schema.vndbVns).values({ vndbId: "v300", title: "Standalone", olang: "ja" });
}, 60_000);

describe("whole_series", () => {
  it("adds every part of the run in release order from the middle one, and says which had none", async () => {
    const call = await connect();
    const res = await call("create_list", {
      name: "Seasons",
      titles: [{ title: "visual_novel:vndb:v102", whole_series: true, note: "Start here?" }, { title: "visual_novel:vndb:v300", whole_series: true }],
    });
    expect(res.added).toEqual(["Season Spring", "Season Summer", "Season Autumn", "Standalone"]);
    expect(res.series).toEqual([{ title: "Season Summer", parts: 3 }]);
    expect(res.no_series_found).toEqual(["Standalone"]);
    const list = await call("get_community_list", { slug: res.created.slug });
    expect(list.items.find((i: Json) => i.title === "Season Summer").note).toMatchObject({ user_text: "Start here?" });
  });
});
