import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, describe, expect, it, vi } from "vitest";
import * as schema from "@/db/schema";
import { getDeck } from "@/lib/grammar/decks";
import { isMarkedKnown } from "@/lib/grammar/srs";

// The actions and queries import the shared db and the signed-in user; both point at a
// fresh PGlite with the real migrations here.
const holder = vi.hoisted(() => ({ db: null as unknown }));
vi.mock("server-only", () => ({}));
vi.mock("@/db", () => ({
  get db() {
    return holder.db;
  },
}));
vi.mock("@/lib/session", () => ({ requireUser: async () => ({ id: "u1", timezone: "UTC" }) }));

const { markPointsKnown, unlockPoints } = await import("@/actions/grammar");
const { countUnlockedToday, getGrammarProgress } = await import("@/lib/grammar-queries");

beforeAll(async () => {
  const pg = drizzle(new PGlite(), { schema });
  await migrate(pg, { migrationsFolder: "./drizzle" });
  await pg.insert(schema.user).values({ id: "u1", name: "Test", email: "t@example.com" });
  holder.db = pg;
}, 60_000);

describe("marking grammar as known", () => {
  const n5 = getDeck("n5")!;

  it("keeps points already in the reviews and marks the rest of a deck known", async () => {
    const first = n5.points[0].id;
    const res = await unlockPoints([first]);
    expect(res.ok && res.data.unlocked).toEqual([first]);

    const marked = await markPointsKnown({ deckId: "n5" });
    expect(marked.ok && marked.data.marked).toBe(n5.points.length - 1);

    const rows = await getGrammarProgress("u1");
    const byId = new Map(rows.map((r) => [r.pointId, r]));
    expect(isMarkedKnown(byId.get(first)!)).toBe(false);
    expect(byId.get(first)!.stage).toBe(1);
    const other = byId.get(n5.points[1].id)!;
    expect(isMarkedKnown(other)).toBe(true);
    expect(other.nextReviewAt).toBeNull();
  });

  it("doesn't count marked points toward the daily new-point limit", async () => {
    expect(await countUnlockedToday("u1", "UTC")).toBe(1);
  });

  it("refuses unknown decks and points", async () => {
    expect((await markPointsKnown({ deckId: "n9" })).ok).toBe(false);
    expect((await markPointsKnown({ pointIds: ["not-a-point"] })).ok).toBe(false);
  });
});
