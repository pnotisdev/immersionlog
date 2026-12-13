/**
 * Test-only helpers for the Jiten mirror: an in-memory PGlite with the real migrations,
 * and a fake api.jiten.moe built from the fixtures. Imported by *.test.ts files only.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import type { Db } from "@/db";
import * as schema from "@/db/schema";
import type { JitenApiDeck } from "./jiten-catalog";

export async function migratedDb(): Promise<Db> {
  const pg = drizzle(new PGlite(), { schema });
  await migrate(pg, { migrationsFolder: "./drizzle" });
  await pg.insert(schema.user).values({ id: "u1", name: "Test", email: "t@example.com" });
  return pg as unknown as Db;
}

export const jitenFixture = (name: string) => JSON.parse(readFileSync(join(__dirname, "sources", "__fixtures__", name), "utf8"));

/** The three decks of jiten-search.json (Frieren anime 40963, Frieren manga 104950, STEINS;GATE 283). */
export function catalogDecks(): JitenApiDeck[] {
  return jitenFixture("jiten-search.json").data;
}

/** n children of a parent, shaped like the fixture's sparse "Episode 1". */
export function childDecks(parent: JitenApiDeck, n: number, firstId = parent.deckId * 1000): JitenApiDeck[] {
  const template = jitenFixture("jiten-detail-parent.json").data.subDecks[0] as JitenApiDeck;
  return Array.from({ length: n }, (_, i) => ({
    ...template,
    deckId: firstId + i,
    parentDeckId: parent.deckId,
    mediaType: parent.mediaType,
    originalTitle: `${parent.mediaType === 9 ? "Volume" : "Episode"} ${i + 1}`,
    characterCount: 1000 + i,
    links: [],
    aliases: [],
  }));
}

export interface FakeJiten {
  fetch: typeof fetch;
  calls: string[];
  /** Status codes to return (in order) before serving normally, per path prefix. */
  failures: { match: string; status: number; retryAfter?: string }[];
}

/** A fake api.jiten.moe: list pages of 50, detail pages of 25 sub-decks (with aliases blanked, like the real one). */
export function fakeJiten(decks: JitenApiDeck[], children: Record<number, JitenApiDeck[]>): FakeJiten {
  const fake: FakeJiten = { calls: [], failures: [], fetch: undefined as unknown as typeof fetch };
  const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
  fake.fetch = (async (input: string | URL | Request) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url);
    fake.calls.push(`${url.pathname}${url.search}`);
    const failure = fake.failures.findIndex((f) => url.pathname.startsWith(f.match));
    if (failure >= 0) {
      const [f] = fake.failures.splice(failure, 1);
      return json({ error: "nope" }, f.status, f.retryAfter ? { "retry-after": f.retryAfter } : {});
    }
    const offset = Number(url.searchParams.get("offset") ?? 0);
    if (url.pathname === "/api/media-deck/get-media-decks") {
      const type = url.searchParams.get("mediaType");
      const filtered = decks.filter((d) => !type || d.mediaType === Number(type));
      return json({ data: filtered.slice(offset, offset + 50), totalItems: filtered.length, pageSize: 50, currentOffset: offset });
    }
    const m = /^\/api\/media-deck\/(\d+)\/detail$/.exec(url.pathname);
    if (m) {
      const id = Number(m[1]);
      const all = [...decks, ...Object.values(children).flat()];
      const main = all.find((d) => d.deckId === id);
      if (!main) return json({ error: "not found" }, 404);
      const parent = main.parentDeckId ? (all.find((d) => d.deckId === main.parentDeckId) ?? null) : null;
      const subs = children[id] ?? [];
      return json({
        data: { parentDeck: parent && { ...parent, aliases: [] }, mainDeck: { ...main, aliases: [] }, subDecks: subs.slice(offset, offset + 25) },
        totalItems: subs.length,
        pageSize: 25,
        currentOffset: offset,
      });
    }
    return json({ error: "unknown" }, 404);
  }) as typeof fetch;
  return fake;
}
