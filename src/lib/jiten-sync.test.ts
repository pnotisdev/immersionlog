import { eq, isNull } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import type { Db } from "@/db";
import * as schema from "@/db/schema";
import type { JitenApiDeck } from "./jiten-catalog";
import { autoLinkItems, loadSyncState, parseSyncArgs, refreshLinkedItems, retryAfterMs, runJitenSync, type SyncOptions } from "./jiten-sync";
import { catalogDecks, childDecks, type FakeJiten, fakeJiten, migratedDb } from "./jiten-test-helpers";
import { upsertExternalItem } from "./media-upsert";
import type { JitenStats } from "./sources/types";

const quiet = () => undefined;
const decks = catalogDecks();
const [frieren, frierenManga] = decks;
const children: Record<number, JitenApiDeck[]> = { 40963: childDecks(frieren, 28), 104950: childDecks(frierenManga, 15) };

let db: Db;
let api: FakeJiten;
let sleeps: number[];
let clock: number;

beforeEach(async () => {
  db = await migratedDb();
  api = fakeJiten(decks, children);
  sleeps = [];
  clock = 1_000_000;
}, 60_000);

// Fake time: sleeping advances the clock, so request spacing is exact and instant.
const run = (argv: string[], extra: { signal?: AbortSignal; maxRetries?: number } = {}) =>
  runJitenSync(db, parseSyncArgs(argv), {
    fetch: (input, init) => api.fetch(input, init),
    sleep: async (ms) => {
      sleeps.push(ms);
      clock += ms;
    },
    clock: () => clock,
    log: quiet,
    ...extra,
  });

const count = async (table: typeof schema.jitenDecks | typeof schema.jitenDeckLinks) => (await db.select().from(table)).length;

describe("parseSyncArgs", () => {
  it("defaults to a polite incremental run", () => {
    expect(parseSyncArgs([])).toMatchObject<Partial<SyncOptions>>({ mode: "incremental", delayMs: 400, concurrency: 1, maxAgeDays: 30, dryRun: false, refreshMediaItems: false, catalog: true });
  });

  it("parses every flag, including --flag=value", () => {
    expect(
      parseSyncArgs(["--full", "--media-type", "7", "--skip-subdecks", "--limit=2", "--delay-ms", "500", "--dry-run", "--refresh-media-items", "--concurrency", "2", "--max-age-days=7", "--restart"]),
    ).toMatchObject({ mode: "full", mediaType: 7, skipSubdecks: true, limit: 2, delayMs: 500, dryRun: true, refreshMediaItems: true, concurrency: 2, maxAgeDays: 7, restart: true });
  });

  it("refuses impolite or unknown options", () => {
    expect(() => parseSyncArgs(["--delay-ms", "10"])).toThrow(/between 100/);
    expect(() => parseSyncArgs(["--concurrency", "8"])).toThrow(/between 1 and 3/);
    expect(() => parseSyncArgs(["--fast"])).toThrow(/Unknown option/);
  });

  it("reads Retry-After as seconds or a date", () => {
    expect(retryAfterMs("3")).toBe(3000);
    expect(retryAfterMs(new Date(Date.now() + 10_000).toUTCString())).toBeGreaterThan(8000);
    expect(retryAfterMs("soon")).toBeNull();
  });
});

describe("runJitenSync", () => {
  it("--dry-run --limit 2 fetches a sample and writes nothing", async () => {
    const report = await run(["--dry-run", "--limit", "2", "--refresh-media-items"]);
    expect(report).toMatchObject({ dryRun: true, listPages: 1, decks: 2, detailDecks: 2 });
    expect(report.aborted).toBeUndefined();
    expect(report.linkSources).toEqual({ anilist: 2, jikan: 1 });
    // One list page, then one sub-deck page for each of the two decks.
    expect(api.calls).toEqual(["/api/media-deck/get-media-decks", "/api/media-deck/40963/detail", "/api/media-deck/104950/detail"]);
    expect(await count(schema.jitenDecks)).toBe(0);
    expect(await db.select().from(schema.jitenSyncState)).toEqual([]);
  });

  it("mirrors the list, pages every sub-deck, then a rerun is idempotent and nearly free", async () => {
    const first = await run(["--full"]);
    expect(first).toMatchObject({ decks: 3, detailDecks: 2, subDecks: 43 });
    expect(first.aborted).toBeUndefined();
    expect(await count(schema.jitenDecks)).toBe(3 + 28 + 15);
    const parent = await db.query.jitenDecks.findFirst({ where: eq(schema.jitenDecks.deckId, 40963) });
    expect(parent).toMatchObject({ hasDetail: true, aliases: frieren.aliases }); // detail's aliases: [] didn't wipe them
    expect(parent?.detailSyncedAt).toBeInstanceOf(Date);
    const state = await loadSyncState(db, "catalog");
    expect(state).toMatchObject({ phase: "done", lastFullSyncAt: expect.any(String) });
    expect(api.calls.length).toBe(1 + 2 + 1); // list, 40963 ×2 pages, 104950 ×1
    // Polite: every request after the first waited exactly --delay-ms.
    expect(sleeps).toEqual([400, 400, 400]);
    expect(await db.select().from(schema.jitenSyncState).where(eq(schema.jitenSyncState.key, "lock"))).toEqual([]);

    api.calls.length = 0;
    const links = await db.select().from(schema.jitenDeckLinks);
    const again = await run(["--incremental"]);
    expect(again).toMatchObject({ decks: 3, detailDecks: 0, linksAdded: 0, linksRemoved: 0 });
    expect(api.calls).toEqual(["/api/media-deck/get-media-decks"]); // sub-decks are fresh
    expect(await db.select().from(schema.jitenDeckLinks)).toEqual(links);
  });

  it("backs off on 429 using Retry-After, and on 5xx exponentially", async () => {
    api.failures.push({ match: "/api/media-deck/get-media-decks", status: 429, retryAfter: "7" }, { match: "/api/media-deck/40963", status: 503 });
    const report = await run(["--skip-subdecks"]);
    expect(report.aborted).toBeUndefined();
    expect(report.retries).toBe(1);
    expect(sleeps.filter((ms) => ms !== 400)).toEqual([7000]);
    sleeps = [];
    const r2 = await run(["--full", "--restart"]);
    expect(r2.retries).toBe(1);
    const backoff = sleeps.filter((ms) => ms !== 400);
    expect(backoff).toHaveLength(1);
    expect(backoff[0]).toBeGreaterThanOrEqual(1000); // 1 s + up to 250 ms jitter
    expect(backoff[0]).toBeLessThan(1250);
  });

  it("aborts after repeated failures with a checkpoint, and the rerun resumes mid-deck", async () => {
    // 40963 has 28 sub-decks = 2 pages; fail the second page past the retry budget.
    await run(["--skip-subdecks"]);
    const realFetch = api.fetch;
    let detailCalls = 0;
    api.fetch = (async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes("/40963/detail")) {
        detailCalls++;
        if (detailCalls > 1) return new Response("down", { status: 502 });
      }
      return realFetch(input);
    }) as typeof fetch;
    const aborted = await run(["--incremental"], { maxRetries: 2 });
    expect(aborted.aborted).toMatch(/failed 3 times/);
    const state = await loadSyncState(db, "catalog");
    expect(state).toMatchObject({ phase: "detail", lastError: expect.stringMatching(/502/) });
    expect(state?.detailInProgress["40963"]).toMatchObject({ offset: 25 });
    expect(await db.select().from(schema.jitenSyncState).where(eq(schema.jitenSyncState.key, "lock"))).toEqual([]);

    api.fetch = realFetch;
    api.calls.length = 0;
    const resumed = await run(["--incremental"]);
    expect(resumed).toMatchObject({ resumed: true, listPages: 0 });
    expect(resumed.aborted).toBeUndefined();
    expect(api.calls[0]).toBe("/api/media-deck/40963/detail?offset=25"); // not page 1 again
    expect((await db.select().from(schema.jitenDecks).where(eq(schema.jitenDecks.parentDeckId, 40963))).length).toBe(28);
    expect(await loadSyncState(db, "catalog")).toMatchObject({ phase: "done", detailInProgress: {} });
  });

  it("stops early on SIGINT (abort signal) and keeps the checkpoint", async () => {
    const stop = new AbortController();
    stop.abort();
    const report = await run(["--full"], { signal: stop.signal });
    expect(report.aborted).toBe("interrupted");
    expect(api.calls).toEqual([]);
  });

  it("refuses to run while another sync holds a fresh lock", async () => {
    await db.insert(schema.jitenSyncState).values({ key: "lock", value: { runId: "other" } });
    expect((await run([])).aborted).toMatch(/lock/);
    expect((await run(["--force", "--skip-subdecks"])).aborted).toBeUndefined();
  });

  it("removes a deck Jiten no longer has, with its sub-decks", async () => {
    await run(["--full"]);
    const remaining = Object.fromEntries(Object.entries(children).filter(([id]) => id !== "104950"));
    api = fakeJiten(decks.filter((d) => d.deckId !== 104950), remaining);
    await db.update(schema.jitenDecks).set({ hasDetail: false }).where(eq(schema.jitenDecks.deckId, 104950));
    const report = await run(["--incremental", "--skip-subdecks"]);
    expect(report.deleted).toBe(0); // list pass doesn't delete
    const r2 = await run(["--incremental"]);
    expect(r2.deleted).toBe(1);
    expect(await db.query.jitenDecks.findFirst({ where: eq(schema.jitenDecks.deckId, 104950) })).toBeUndefined();
    expect((await db.select().from(schema.jitenDecks).where(eq(schema.jitenDecks.parentDeckId, 104950))).length).toBe(0);
  });
});

describe("phase 3: media_items", () => {
  it("refreshes linked stats (character totals follow) and links unlinked items, idempotently", async () => {
    // Items added before the mirror existed: one linked by hand to an old count, one never linked.
    const vn = await upsertExternalItem(
      db,
      { source: "vndb", sourceId: "v2002", mediaType: "visual_novel", title: "Steins;Gate", titleNative: null, coverUrl: null, year: 2009, description: null, externalUrl: null, totalAmount: null, totalUnit: null, metadata: {} },
      "u1",
    );
    await db
      .update(schema.mediaItems)
      .set({ metadata: { jiten: { deckId: 283, parentDeckId: null, characterCount: 600_000, fetchedAt: "2026-01-01T00:00:00Z" } }, totalAmount: 600_000, totalUnit: "characters" })
      .where(eq(schema.mediaItems.id, vn.id));
    const anime = await upsertExternalItem(
      db,
      { source: "jikan", sourceId: "anime:52991", mediaType: "anime", title: "Frieren", titleNative: null, coverUrl: null, year: 2023, description: null, externalUrl: null, totalAmount: 28, totalUnit: "episodes", metadata: {} },
      "u1",
    );

    const report = await run(["--full", "--refresh-media-items"]);
    expect(report).toMatchObject({ refreshed: 1, autoLinked: 1 });
    const vnRow = (await db.query.mediaItems.findFirst({ where: eq(schema.mediaItems.id, vn.id) }))!;
    expect((vnRow.metadata?.jiten as JitenStats).characterCount).toBe(695712);
    expect(vnRow.totalAmount).toBe(695712);
    const animeRow = (await db.query.mediaItems.findFirst({ where: eq(schema.mediaItems.id, anime.id) }))!;
    expect(animeRow.metadata).toMatchObject({ jiten: { deckId: 40963 }, links: { jiten: "https://jiten.moe/decks/media/40963/detail" } });
    expect(animeRow.totalAmount).toBe(28);

    expect(await refreshLinkedItems(db, { dryRun: false, log: quiet })).toBe(0);
    expect(await autoLinkItems(db, { dryRun: false, log: quiet })).toBe(0);
    const state = await loadSyncState(db, "catalog");
    expect(state?.lastRefresh).toMatchObject({ refreshed: 1, autoLinked: 1 });
  });

  it("--no-catalog --refresh-media-items makes no requests", async () => {
    const report = await run(["--no-catalog", "--refresh-media-items"]);
    expect(report).toMatchObject({ requests: 0, refreshed: 0, autoLinked: 0 });
    expect(await db.select().from(schema.jitenDecks).where(isNull(schema.jitenDecks.parentDeckId))).toEqual([]);
  });
});
