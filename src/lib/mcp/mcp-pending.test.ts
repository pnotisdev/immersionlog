/** A key from search_new_titles still adds its title when the source goes quiet, and fills in later. */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";
import * as schema from "@/db/schema";
import type { SearchResult } from "@/lib/sources";
import { migratedDb } from "../jiten-test-helpers";

const holder = vi.hoisted(() => ({ db: null as unknown as Record<PropertyKey, unknown> }));
vi.mock("@/db", async () => ({
  schema: await vi.importActual("@/db/schema"),
  db: new Proxy({}, { get: (_t, p) => { const v = holder.db[p]; return typeof v === "function" ? v.bind(holder.db) : v; } }),
}));
vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("no network in tools"); }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
const sources = vi.hoisted(() => ({ search: vi.fn(), lookup: vi.fn() }));
vi.mock("@/lib/sources", async () => ({
  ...(await vi.importActual<object>("@/lib/sources")),
  searchExternal: sources.search,
  lookupExternal: sources.lookup,
}));

const { buildMcpServer } = await import("../mcp-tools");
const { refreshPendingItems } = await import("../pending-details");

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

const MAID: SearchResult = {
  source: "anilist",
  sourceId: "170019",
  mediaType: "anime",
  title: "最近雇ったメイドが怪しい",
  titleNative: "最近雇ったメイドが怪しい",
  coverUrl: null,
  bannerUrl: null,
  year: 2024,
  description: null,
  externalUrl: "https://anilist.co/anime/170019",
  totalAmount: 11,
  totalUnit: "episodes",
  metadata: {},
};

let db: Awaited<ReturnType<typeof migratedDb>>;
beforeAll(async () => {
  db = await migratedDb();
  holder.db = db as unknown as Record<PropertyKey, unknown>;
}, 60_000);

describe("titles whose source stops answering", () => {
  it("are added from the search's own answer and marked for the refresh", async () => {
    const call = await connect();
    sources.search.mockResolvedValue({ results: [MAID] });
    const found = await call("search_new_titles", { query: "最近雇ったメイドが怪しい", medium: "anime" });
    expect(found.titles[0].key).toBe("anime:anilist:170019");

    sources.lookup.mockRejectedValue(new Error("anilist timed out"));
    const res = await call("create_list", { name: "Maids", titles: [{ title: "anime:anilist:170019" }] });
    expect(res.added).toEqual(["最近雇ったメイドが怪しい"]);
    expect(res.details_pending).toEqual(["最近雇ったメイドが怪しい"]);
    const row = await db.query.mediaItems.findFirst({ where: eq(schema.mediaItems.sourceId, "170019") });
    expect(row?.metadata).toMatchObject({ detailsPending: true });
  });

  it("refuses a key nothing remembers while the source is down", async () => {
    const call = await connect();
    const res = await call("create_list", { name: "Other", titles: [{ title: "anime:anilist:999" }] });
    expect(res.not_added[0].reason).toMatch(/didn't answer/);
  });

  it("are filled in overnight once the source answers again", async () => {
    expect(await refreshPendingItems(db)).toEqual({ filled: 0, still_pending: 1, gone: 0 });
    sources.lookup.mockResolvedValue({ ...MAID, description: "A maid with secrets.", metadata: { details: { Studio: "Silver Link" } } });
    expect(await refreshPendingItems(db)).toEqual({ filled: 1, still_pending: 0, gone: 0 });
    const row = await db.query.mediaItems.findFirst({ where: eq(schema.mediaItems.sourceId, "170019") });
    expect(row?.description).toBe("A maid with secrets.");
    expect(row?.metadata).not.toHaveProperty("detailsPending");
  });
});
