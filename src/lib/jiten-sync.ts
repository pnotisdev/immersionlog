/**
 * The Jiten.moe catalog sync behind `pnpm sync:jiten` (scripts/sync-jiten.ts). Runs as a
 * CLI, never inside an HTTP request: a full pass is ~20k decks plus their sub-decks.
 *
 *   Phase 1  list    GET /api/media-deck/get-media-decks?offset=   (50/page, every page)
 *   Phase 2  detail  GET /api/media-deck/{id}/detail?offset=       (25 sub-decks/page)
 *                    for decks with sub-decks that were never paged, changed their
 *                    sub-deck count, or (incremental) are older than --max-age-days
 *   Phase 3  refresh media_items: re-stamp metadata.jiten on linked items, and link
 *                    unlinked AniList/MAL/VNDB/TMDB/… items via jiten_deck_links
 *
 * Polite by construction: one request at a time by default, a fixed gap between request
 * starts (--delay-ms), a descriptive User-Agent, exponential backoff that honours
 * Retry-After on 429/5xx. Every page is checkpointed in jiten_sync_state, so an aborted
 * or interrupted run picks up where it stopped when started again.
 */
import "server-only";
import { randomUUID } from "node:crypto";
import { hostname } from "node:os";
import { and, asc, eq, gt, isNotNull, isNull, lt, notInArray, or, sql } from "drizzle-orm";
import type { Db } from "@/db";
import { jitenDeckLinks, jitenDecks, jitenSyncState, mediaItems } from "@/db/schema";
import {
  deleteJitenDeck,
  findJitenMatches,
  findJitenYouTubeChannelFallback,
  type JitenApiDeck,
  markDetailSynced,
  resetCatalogMemo,
  statsForDecks,
  upsertJitenDecks,
} from "@/lib/jiten-catalog";
import { applyJitenLink } from "@/lib/media-upsert";
import { userAgent } from "@/lib/sources/http";
import { jitenDetails, parseJitenLink, sameJitenStats } from "@/lib/sources/jiten-deck";
import type { JitenStats } from "@/lib/sources/types";

const API = "https://api.jiten.moe";
const API_HOST = "api.jiten.moe";

// --- Options --------------------------------------------------------------------------

export interface SyncOptions {
  mode: "full" | "incremental";
  mediaType: number | null;
  skipSubdecks: boolean;
  /** Max top-level decks in phase 1 and max decks paged in phase 2, this run. The rest resume next run. */
  limit: number | null;
  delayMs: number;
  concurrency: number;
  maxAgeDays: number;
  dryRun: boolean;
  refreshMediaItems: boolean;
  /** false (--no-catalog): skip phases 1–2, e.g. only refresh media_items. */
  catalog: boolean;
  restart: boolean;
  force: boolean;
  help: boolean;
}

export const SYNC_USAGE = `Usage: pnpm sync:jiten [options]

  --incremental          (default) scan the deck list, page sub-decks only where missing,
                         changed or older than --max-age-days
  --full                 scan the deck list and re-page every deck's sub-decks
  --media-type <1-10>    only one Jiten media type (1 anime … 9 manga, 10 audio)
  --skip-subdecks        phase 1 only
  --limit <n>            at most n decks per phase this run (the rest resume next run)
  --delay-ms <n>         gap between request starts, default 400, minimum 100
  --concurrency <1-3>    sub-deck requests in flight, default 1
  --max-age-days <n>     incremental: re-page sub-decks older than this, default 30
  --refresh-media-items  phase 3: refresh metadata.jiten on linked items and link
                         unlinked external items through jiten_deck_links
  --no-catalog           skip phases 1-2 (use with --refresh-media-items)
  --dry-run              fetch and report, write nothing (one sub-deck page per deck)
  --restart              ignore a saved checkpoint and start over
  --force                run even if another sync holds the lock`;

function intArg(name: string, raw: string | undefined, min: number, max: number): number {
  const n = Number(raw);
  if (raw == null || !Number.isInteger(n) || n < min || n > max) throw new Error(`${name} needs an integer between ${min} and ${max}`);
  return n;
}

export function parseSyncArgs(argv: string[]): SyncOptions {
  const o: SyncOptions = {
    mode: "incremental",
    mediaType: null,
    skipSubdecks: false,
    limit: null,
    delayMs: 400,
    concurrency: 1,
    maxAgeDays: 30,
    dryRun: false,
    refreshMediaItems: false,
    catalog: true,
    restart: false,
    force: false,
    help: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const [flag, inline] = argv[i].split("=", 2) as [string, string | undefined];
    const value = () => inline ?? argv[++i];
    switch (flag) {
      case "--full":
        o.mode = "full";
        break;
      case "--incremental":
        o.mode = "incremental";
        break;
      case "--media-type":
        o.mediaType = intArg(flag, value(), 1, 99);
        break;
      case "--skip-subdecks":
        o.skipSubdecks = true;
        break;
      case "--limit":
        o.limit = intArg(flag, value(), 0, 10_000_000);
        break;
      case "--delay-ms":
        o.delayMs = intArg(flag, value(), 100, 600_000);
        break;
      case "--concurrency":
        o.concurrency = intArg(flag, value(), 1, 3);
        break;
      case "--max-age-days":
        o.maxAgeDays = intArg(flag, value(), 0, 3650);
        break;
      case "--dry-run":
        o.dryRun = true;
        break;
      case "--refresh-media-items":
        o.refreshMediaItems = true;
        break;
      case "--no-catalog":
        o.catalog = false;
        break;
      case "--restart":
        o.restart = true;
        break;
      case "--force":
        o.force = true;
        break;
      case "--help":
      case "-h":
        o.help = true;
        break;
      default:
        throw new Error(`Unknown option ${argv[i]}`);
    }
  }
  return o;
}

// --- Polite HTTP ----------------------------------------------------------------------

/** Stops the run; the checkpoint is saved and the next run resumes. */
export class SyncAbort extends Error {
  name = "SyncAbort";
}

/** A non-retryable answer (4xx other than 404/429). In phase 2 it skips the deck instead of stopping. */
class BadResponse extends SyncAbort {
  name = "BadResponse";
}

export interface SyncDeps {
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  /** Milliseconds clock for request spacing (tests pair it with a fake sleep). */
  clock?: () => number;
  log?: (line: string) => void;
  now?: () => Date;
  /** Abort between requests (SIGINT/SIGTERM in the CLI); state is saved first. */
  signal?: AbortSignal;
  maxRetries?: number;
}

const realSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const REQUEST_TIMEOUT_MS = 30_000;
const MAX_BACKOFF_MS = 120_000;
const MAX_RETRY_AFTER_MS = 15 * 60_000;

/** Retry-After as seconds or an HTTP date → ms, or null. */
export function retryAfterMs(header: string | null, now = Date.now()): number | null {
  if (!header) return null;
  const s = Number(header);
  if (Number.isFinite(s) && s >= 0) return Math.min(s * 1000, MAX_RETRY_AFTER_MS);
  const at = Date.parse(header);
  return Number.isNaN(at) ? null : Math.min(Math.max(at - now, 0), MAX_RETRY_AFTER_MS);
}

class JitenHttp {
  private nextSlot = 0;
  requests = 0;
  retries = 0;
  private readonly fetchImpl: typeof fetch;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly clock: () => number;
  private readonly maxRetries: number;
  private readonly ua = `${userAgent()} catalog-sync (one request at a time; contact via site)`;

  constructor(
    private readonly delayMs: number,
    private readonly deps: SyncDeps,
    private readonly log: (line: string) => void,
  ) {
    this.fetchImpl = deps.fetch ?? fetch;
    this.sleep = deps.sleep ?? realSleep;
    this.clock = deps.clock ?? Date.now;
    this.maxRetries = deps.maxRetries ?? 6;
  }

  /** Reserve the next start slot: starts are always ≥ delayMs apart, whatever the concurrency. */
  private async slot() {
    const now = this.clock();
    const at = Math.max(now, this.nextSlot);
    this.nextSlot = at + this.delayMs;
    if (at > now) await this.sleep(at - now);
  }

  /** GET a JSON path on api.jiten.moe. 404 → null. Retries 429/5xx/network errors, then throws SyncAbort. */
  async get<T>(path: string, params: Record<string, string | number | undefined> = {}): Promise<T | null> {
    const url = new URL(path, API);
    for (const [k, v] of Object.entries(params)) if (v !== undefined) url.searchParams.set(k, String(v));
    if (url.hostname !== API_HOST) throw new SyncAbort(`refusing to fetch ${url.hostname}`);

    for (let attempt = 0; ; attempt++) {
      if (this.deps.signal?.aborted) throw new SyncAbort("interrupted");
      await this.slot();
      this.requests++;
      let wait: number | null = null;
      let reason: string;
      try {
        const res = await this.fetchImpl(url, {
          headers: { "User-Agent": this.ua, Accept: "application/json" },
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
          redirect: "error",
        });
        if (res.status === 404) return null;
        if (res.ok) return (await res.json()) as T;
        reason = `HTTP ${res.status}`;
        if (res.status !== 429 && res.status < 500) throw new BadResponse(`GET ${url.pathname}${url.search} → ${reason}`);
        wait = retryAfterMs(res.headers.get("retry-after"));
      } catch (err) {
        if (err instanceof SyncAbort) throw err;
        reason = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
      }
      if (attempt >= this.maxRetries) throw new SyncAbort(`GET ${url.pathname}${url.search} failed ${attempt + 1} times (last: ${reason})`);
      const backoff = wait ?? Math.min(MAX_BACKOFF_MS, 1000 * 2 ** attempt) + Math.floor(Math.random() * 250);
      this.retries++;
      this.log(`  ${reason} on ${url.pathname}${url.search}; retry ${attempt + 1}/${this.maxRetries} in ${Math.round(backoff / 1000)}s`);
      await this.sleep(backoff);
      // Don't let the next request start right after a long wait's end plus other queued work.
      this.nextSlot = Math.max(this.nextSlot, this.clock() + this.delayMs);
    }
  }
}

// --- State ----------------------------------------------------------------------------

interface ListPage {
  data: JitenApiDeck[];
  totalItems?: number;
  pageSize?: number;
}

interface DetailPage {
  data: { parentDeck: JitenApiDeck | null; mainDeck: JitenApiDeck; subDecks: JitenApiDeck[] };
  totalItems?: number;
}

export interface CatalogState {
  runId: string;
  mode: SyncOptions["mode"];
  mediaType: number | null;
  phase: "list" | "detail" | "done";
  startedAt: string;
  listOffset: number;
  listTotal: number | null;
  /** Decks being paged right now: resume from `offset`; children older than `startedAt` are pruned at the end. */
  detailInProgress: Record<string, { offset: number; startedAt: string }>;
  counts: { decks: number; subDecks: number; detailDecks: number; linksAdded: number; linksRemoved: number; deleted: number };
  finishedAt?: string;
  lastFullSyncAt?: string;
  lastIncrementalSyncAt?: string;
  lastListSyncAt?: string;
  lastError?: string | null;
  lastRefresh?: { at: string; refreshed: number; autoLinked: number };
}

const LOCK_KEY = "lock";
const LOCK_STALE_MS = 15 * 60_000;
const RESUME_WITHIN_MS = 7 * 24 * 3600_000;

export const stateKey = (mediaType: number | null) => (mediaType ? `catalog:type:${mediaType}` : "catalog");

export async function loadSyncState(db: Db, key: string): Promise<CatalogState | null> {
  const [row] = await db.select().from(jitenSyncState).where(eq(jitenSyncState.key, key));
  return (row?.value as unknown as CatalogState | undefined) ?? null;
}

async function saveState(db: Db, key: string, value: CatalogState, now: Date) {
  await db
    .insert(jitenSyncState)
    .values({ key, value: value as unknown as Record<string, unknown>, updatedAt: now })
    .onConflictDoUpdate({ target: jitenSyncState.key, set: { value: sql`excluded.value`, updatedAt: sql`excluded.updated_at` } });
}

/** Take the sync lock unless a live holder heartbeat is recent. */
async function acquireLock(db: Db, runId: string, now: Date, force: boolean): Promise<boolean> {
  const value = { runId, pid: process.pid, host: hostname(), startedAt: now.toISOString() };
  const staleBefore = new Date(now.getTime() - LOCK_STALE_MS).toISOString();
  const rows = await db
    .insert(jitenSyncState)
    .values({ key: LOCK_KEY, value, updatedAt: now })
    .onConflictDoUpdate({
      target: jitenSyncState.key,
      set: { value: sql`excluded.value`, updatedAt: sql`excluded.updated_at` },
      setWhere: force ? undefined : sql`${jitenSyncState.updatedAt} < ${staleBefore}::timestamptz`,
    })
    .returning({ key: jitenSyncState.key });
  return rows.length > 0;
}

async function heartbeat(db: Db, runId: string, now: Date) {
  await db.update(jitenSyncState).set({ updatedAt: now }).where(and(eq(jitenSyncState.key, LOCK_KEY), sql`${jitenSyncState.value}->>'runId' = ${runId}`));
}

async function releaseLock(db: Db, runId: string) {
  await db.delete(jitenSyncState).where(and(eq(jitenSyncState.key, LOCK_KEY), sql`${jitenSyncState.value}->>'runId' = ${runId}`));
}

// --- Run ------------------------------------------------------------------------------

export interface SyncReport {
  dryRun: boolean;
  resumed: boolean;
  listPages: number;
  decks: number;
  detailDecks: number;
  subDecks: number;
  linksAdded: number;
  linksRemoved: number;
  deleted: number;
  /** Link sources seen in phase 1 (dry runs report what would be stored). */
  linkSources: Record<string, number>;
  refreshed: number;
  autoLinked: number;
  requests: number;
  retries: number;
  /** Set when the run stopped early; the checkpoint is saved and a rerun resumes. */
  aborted?: string;
}

export async function runJitenSync(db: Db, opts: SyncOptions, deps: SyncDeps = {}): Promise<SyncReport> {
  const log = deps.log ?? ((line: string) => console.log(line));
  const now = deps.now ?? (() => new Date());
  const http = new JitenHttp(opts.delayMs, deps, log);
  const report: SyncReport = {
    dryRun: opts.dryRun,
    resumed: false,
    listPages: 0,
    decks: 0,
    detailDecks: 0,
    subDecks: 0,
    linksAdded: 0,
    linksRemoved: 0,
    deleted: 0,
    linkSources: {},
    refreshed: 0,
    autoLinked: 0,
    requests: 0,
    retries: 0,
  };
  const key = stateKey(opts.mediaType);
  const runId = randomUUID();
  const writes = !opts.dryRun;

  if (writes && !(await acquireLock(db, runId, now(), opts.force))) {
    report.aborted = "another sync holds the lock (rerun with --force if it died)";
    return report;
  }

  let state: CatalogState | null = null;
  const persist = async () => {
    if (!writes || !state) return;
    const at = now();
    await saveState(db, key, state, at);
    await heartbeat(db, runId, at);
  };

  try {
    if (opts.catalog) {
      const previous = writes ? await loadSyncState(db, key) : null;
      const resumable =
        !!previous &&
        !opts.restart &&
        previous.phase !== "done" &&
        previous.mode === opts.mode &&
        previous.mediaType === opts.mediaType &&
        now().getTime() - Date.parse(previous.startedAt) < RESUME_WITHIN_MS;
      state = resumable
        ? previous!
        : {
            runId,
            mode: opts.mode,
            mediaType: opts.mediaType,
            phase: "list",
            startedAt: now().toISOString(),
            listOffset: 0,
            listTotal: null,
            detailInProgress: {},
            counts: { decks: 0, subDecks: 0, detailDecks: 0, linksAdded: 0, linksRemoved: 0, deleted: 0 },
            lastFullSyncAt: previous?.lastFullSyncAt,
            lastIncrementalSyncAt: previous?.lastIncrementalSyncAt,
            lastListSyncAt: previous?.lastListSyncAt,
            lastRefresh: previous?.lastRefresh,
          };
      state.lastError = null;
      report.resumed = resumable;
      log(
        `${opts.dryRun ? "[dry run] " : ""}${resumable ? `resuming ${state.mode} sync from ${state.phase}` : `${opts.mode} sync`}` +
          `${opts.mediaType ? `, media type ${opts.mediaType}` : ""}, ${opts.delayMs} ms between requests`,
      );

      // Phase 1: the deck list.
      const dryRunParents: JitenApiDeck[] = [];
      let listDone = state.phase !== "list";
      if (!listDone) {
        let remaining = opts.limit ?? Infinity;
        while (remaining > 0) {
          const page = await http.get<ListPage>("/api/media-deck/get-media-decks", { offset: state.listOffset || undefined, mediaType: opts.mediaType ?? undefined });
          report.listPages++;
          const all = page?.data ?? [];
          const decks = all.slice(0, Math.min(all.length, remaining));
          state.listTotal = page?.totalItems ?? state.listTotal;
          for (const d of decks)
            for (const l of d.links ?? []) {
              const src = parseJitenLink(l.url)?.source ?? "invalid";
              report.linkSources[src] = (report.linkSources[src] ?? 0) + 1;
            }
          if (writes) {
            const r = await upsertJitenDecks(db, decks, { origin: "list", now: now() });
            report.linksAdded += r.linksAdded;
            report.linksRemoved += r.linksRemoved;
          } else {
            dryRunParents.push(...decks.filter((d) => d.childrenDeckCount > 0));
          }
          report.decks += decks.length;
          state.counts.decks += decks.length;
          remaining -= decks.length;
          state.listOffset += decks.length;
          const finished = all.length === 0 || (state.listTotal != null && state.listOffset >= state.listTotal);
          if (finished) {
            listDone = true;
            state.phase = opts.skipSubdecks ? "done" : "detail";
            state.lastListSyncAt = now().toISOString();
          }
          await persist();
          if (state.listOffset % 1000 < decks.length || finished) log(`  list: ${state.listOffset}/${state.listTotal ?? "?"} decks`);
          if (finished) break;
        }
      }

      // Phase 2: sub-decks. A --limit run samples it even before the list is complete
      // (the list resumes from its offset next run; phase 2 picks its decks from the DB).
      let detailDone = opts.skipSubdecks;
      if (!opts.skipSubdecks && (listDone || opts.limit != null)) {
        detailDone = await syncDetails(db, http, opts, state, report, { log, now, persist, writes, dryRunParents });
        if (listDone && detailDone) state.phase = "done";
      }

      if (listDone && detailDone && opts.limit == null) {
        state.finishedAt = now().toISOString();
        if (!opts.skipSubdecks) state[opts.mode === "full" ? "lastFullSyncAt" : "lastIncrementalSyncAt"] = state.finishedAt;
      }
      await persist();
      if (writes) resetCatalogMemo(db);
    }

    // Phase 3: media_items.
    if (opts.refreshMediaItems) {
      if (deps.signal?.aborted) throw new SyncAbort("interrupted");
      report.refreshed = await refreshLinkedItems(db, { dryRun: opts.dryRun, log });
      report.autoLinked = await autoLinkItems(db, { dryRun: opts.dryRun, log });
      if (writes) {
        const scoped = state ?? (await loadSyncState(db, key));
        if (scoped) {
          scoped.lastRefresh = { at: now().toISOString(), refreshed: report.refreshed, autoLinked: report.autoLinked };
          state = scoped;
          await persist();
        }
      }
    }
  } catch (err) {
    if (!(err instanceof SyncAbort)) throw err;
    report.aborted = err.message;
    if (state) {
      state.lastError = err.message;
      await persist().catch(() => undefined);
    }
    log(`stopped: ${err.message}${writes ? " (checkpoint saved; run again to resume)" : ""}`);
  } finally {
    report.requests = http.requests;
    report.retries = http.retries;
    if (writes) await releaseLock(db, runId).catch(() => undefined);
  }
  return report;
}

/** Phase 2. Returns true when no deck is left to page (within this run's limit). */
async function syncDetails(
  db: Db,
  http: JitenHttp,
  opts: SyncOptions,
  state: CatalogState,
  report: SyncReport,
  ctx: { log: (l: string) => void; now: () => Date; persist: () => Promise<void>; writes: boolean; dryRunParents: JitenApiDeck[] },
): Promise<boolean> {
  const { log, now, persist, writes } = ctx;
  let budget = opts.limit ?? Infinity;
  const skipped = new Set<number>();
  let consecutiveFailures = 0;

  const staleBefore = new Date(now().getTime() - opts.maxAgeDays * 24 * 3600_000);
  const runStart = new Date(state.startedAt);
  const needsDetail = and(
    gt(jitenDecks.childrenDeckCount, 0),
    opts.mediaType ? eq(jitenDecks.mediaType, opts.mediaType) : undefined,
    opts.mode === "full"
      ? or(isNull(jitenDecks.detailSyncedAt), lt(jitenDecks.detailSyncedAt, runStart))
      : or(eq(jitenDecks.hasDetail, false), isNull(jitenDecks.detailSyncedAt), lt(jitenDecks.detailSyncedAt, staleBefore)),
  );

  async function nextBatch(cursor: number, size: number): Promise<{ deckId: number; title: string }[]> {
    if (!writes) {
      return ctx.dryRunParents
        .filter((d) => d.deckId > cursor)
        .sort((a, b) => a.deckId - b.deckId)
        .slice(0, size)
        .map((d) => ({ deckId: d.deckId, title: d.originalTitle }));
    }
    // In-progress decks first (resume), then by id.
    const inProgress = Object.keys(state.detailInProgress).map(Number).filter((id) => id > cursor);
    const rows = await db
      .select({ deckId: jitenDecks.deckId, title: jitenDecks.originalTitle })
      .from(jitenDecks)
      .where(and(needsDetail, gt(jitenDecks.deckId, cursor), skipped.size ? notInArray(jitenDecks.deckId, [...skipped]) : undefined))
      .orderBy(sql`${jitenDecks.deckId} in (${sql.join([0, ...inProgress].map((id) => sql`${id}`), sql`, `)}) desc`, asc(jitenDecks.deckId))
      .limit(size);
    return rows;
  }

  async function pageDeck(deckId: number, title: string) {
    const progress = state.detailInProgress[deckId] ?? { offset: 0, startedAt: now().toISOString() };
    state.detailInProgress[deckId] = progress;
    let total = Infinity;
    while (progress.offset < total) {
      const page = await http.get<DetailPage>(`/api/media-deck/${deckId}/detail`, { offset: progress.offset || undefined });
      if (!page?.data?.mainDeck) {
        log(`  deck ${deckId} is gone from Jiten; removing it`);
        if (writes) await deleteJitenDeck(db, deckId);
        report.deleted++;
        state.counts.deleted++;
        delete state.detailInProgress[deckId];
        return;
      }
      const subs = page.data.subDecks ?? [];
      total = page.totalItems ?? subs.length;
      if (writes) {
        if (progress.offset === 0) await upsertJitenDecks(db, [page.data.parentDeck, page.data.mainDeck].filter((d): d is JitenApiDeck => !!d), { origin: "detail", now: now() });
        await upsertJitenDecks(db, subs, { origin: "detail", childOrderStart: progress.offset, now: now() });
      }
      report.subDecks += subs.length;
      state.counts.subDecks += subs.length;
      progress.offset += subs.length;
      await persist();
      // A dry run samples one page of sub-decks per deck.
      if (subs.length === 0 || !writes) break;
    }
    if (writes) {
      // Children Jiten no longer lists (not re-upserted during this pass).
      await db.delete(jitenDecks).where(and(eq(jitenDecks.parentDeckId, deckId), lt(jitenDecks.syncedAt, new Date(progress.startedAt))));
      await markDetailSynced(db, deckId, now());
    }
    delete state.detailInProgress[deckId];
    report.detailDecks++;
    state.counts.detailDecks++;
    if (report.detailDecks % 100 === 0) log(`  sub-decks: ${report.detailDecks} decks paged (last: ${title})`);
  }

  let cursor = 0;
  while (budget > 0) {
    const batch = await nextBatch(cursor, Math.min(50, budget));
    if (!batch.length) {
      log(`  sub-decks: done (${report.detailDecks} decks, ${report.subDecks} sub-decks this run)`);
      return true;
    }
    cursor = Math.max(cursor, ...batch.map((b) => b.deckId));
    const queue = [...batch];
    const worker = async () => {
      for (let next = queue.shift(); next; next = queue.shift()) {
        if (budget <= 0) return;
        budget--;
        try {
          await pageDeck(next.deckId, next.title);
          consecutiveFailures = 0;
        } catch (err) {
          if (err instanceof SyncAbort && !(err instanceof BadResponse)) throw err; // retries exhausted / interrupted
          // A one-off bad payload: skip this deck for the rest of the run.
          skipped.add(next.deckId);
          consecutiveFailures++;
          log(`  deck ${next.deckId} skipped: ${err instanceof Error ? err.message : err}`);
          if (consecutiveFailures >= 10) throw new SyncAbort(`10 decks in a row failed (last: ${err instanceof Error ? err.message : err})`);
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(opts.concurrency, queue.length) }, worker));
  }
  return false;
}

// --- Phase 3: media_items -------------------------------------------------------------

const PAGE = 500;

/**
 * Re-stamp metadata.jiten on every item linked to a mirrored deck whose numbers moved.
 * A character total that came from the old stats follows the new count; any other total
 * (a source's own length, a user's number) is left alone. Returns how many changed.
 */
export async function refreshLinkedItems(db: Db, { dryRun, log }: { dryRun: boolean; log: (l: string) => void }): Promise<number> {
  let cursor: string | null = null;
  let changed = 0;
  for (;;) {
    const rows = await db
      .select({ id: mediaItems.id, source: mediaItems.source, totalAmount: mediaItems.totalAmount, totalUnit: mediaItems.totalUnit, metadata: mediaItems.metadata })
      .from(mediaItems)
      .where(and(sql`${mediaItems.metadata}->'jiten'->>'deckId' is not null`, cursor ? gt(mediaItems.id, cursor) : undefined))
      .orderBy(asc(mediaItems.id))
      .limit(PAGE);
    if (!rows.length) break;
    cursor = rows[rows.length - 1].id;
    const deckId = (r: (typeof rows)[number]) => Number((r.metadata?.jiten as JitenStats | undefined)?.deckId);
    const stats = await statsForDecks(db, rows.map(deckId).filter((id) => Number.isInteger(id) && id > 0));
    for (const r of rows) {
      const old = r.metadata?.jiten as JitenStats | undefined;
      const fresh = stats.get(deckId(r));
      if (!fresh || sameJitenStats(old, fresh)) continue;
      changed++;
      if (dryRun) continue;
      const followTotal =
        r.totalUnit === "characters" && old?.characterCount != null && r.totalAmount === old.characterCount && fresh.characterCount != null;
      const details = r.source === "jiten" ? sql`, 'details', coalesce(${mediaItems.metadata}->'details', '{}'::jsonb) || ${JSON.stringify(jitenDetails(fresh))}::jsonb` : sql``;
      await db
        .update(mediaItems)
        .set({
          metadata: sql`coalesce(${mediaItems.metadata}, '{}'::jsonb) || jsonb_build_object('jiten', ${JSON.stringify(fresh)}::jsonb${details})`,
          ...(followTotal ? { totalAmount: fresh.characterCount } : {}),
        })
        // Skip it if someone relinked another deck in the meantime.
        .where(and(eq(mediaItems.id, r.id), sql`${mediaItems.metadata}->'jiten'->>'deckId' = ${String(fresh.deckId)}`));
    }
  }
  log(`  media items: ${changed} linked item(s) ${dryRun ? "would be " : ""}refreshed`);
  return changed;
}

/**
 * Link external items that have no Jiten stats to the deck whose cross-links name their
 * (source, source_id), with the same rules as a hand link (applyJitenLink) and the same
 * guard as autoLinkJiten: never over a user's link or a deliberate unlink.
 */
export async function autoLinkItems(db: Db, { dryRun, log }: { dryRun: boolean; log: (l: string) => void }): Promise<number> {
  let cursor: string | null = null;
  let linked = 0;
  for (;;) {
    const rows = await db
      .select({
        id: mediaItems.id,
        type: mediaItems.type,
        source: mediaItems.source,
        sourceId: mediaItems.sourceId,
        totalAmount: mediaItems.totalAmount,
        totalUnit: mediaItems.totalUnit,
      })
      .from(mediaItems)
      .where(
        and(
          notInArray(mediaItems.source, ["manual", "jiten"]),
          isNotNull(mediaItems.sourceId),
          sql`${mediaItems.metadata}->'jiten' is null`,
          sql`coalesce((${mediaItems.metadata}->>'jitenUnlinked')::boolean, false) = false`,
          sql`exists (select 1 from ${jitenDeckLinks} where ${jitenDeckLinks.source} = ${mediaItems.source}::text and ${jitenDeckLinks.sourceId} = ${mediaItems.sourceId})`,
          cursor ? gt(mediaItems.id, cursor) : undefined,
        ),
      )
      .orderBy(asc(mediaItems.id))
      .limit(PAGE);
    if (!rows.length) break;
    cursor = rows[rows.length - 1].id;
    const matches = await findJitenMatches(
      db,
      rows.map((r) => ({ source: r.source, sourceId: r.sourceId!, type: r.type })),
    );
    for (const r of rows) {
      const m = matches.get(`${r.source}\u0000${r.sourceId}`);
      if (!m) continue;
      if (dryRun) {
        linked++;
        continue;
      }
      if (await applyJitenLink(db, r, m.stats, m.url, { onlyIfUnlinked: true })) linked++;
    }
  }
  // Second pass: YouTube videos/channels not individually matched can inherit channel-level Jiten baseline stats.
  let ytCursor: string | null = null;
  for (;;) {
    const ytRows = await db
      .select({
        id: mediaItems.id,
        type: mediaItems.type,
        source: mediaItems.source,
        sourceId: mediaItems.sourceId,
        totalAmount: mediaItems.totalAmount,
        totalUnit: mediaItems.totalUnit,
        metadata: mediaItems.metadata,
      })
      .from(mediaItems)
      .where(
        and(
          eq(mediaItems.source, "youtube"),
          sql`${mediaItems.metadata}->'jiten' is null`,
          sql`coalesce((${mediaItems.metadata}->>'jitenUnlinked')::boolean, false) = false`,
          ytCursor ? gt(mediaItems.id, ytCursor) : undefined,
        ),
      )
      .orderBy(asc(mediaItems.id))
      .limit(PAGE);
    if (!ytRows.length) break;
    ytCursor = ytRows[ytRows.length - 1].id;
    for (const r of ytRows) {
      const md = r.metadata ?? {};
      const m = await findJitenYouTubeChannelFallback(db, {
        channelId: typeof md.channelId === "string" ? md.channelId : null,
        channelName: typeof md.channel === "string" ? md.channel : null,
      });
      if (!m) continue;
      if (dryRun) {
        linked++;
        continue;
      }
      if (await applyJitenLink(db, r, m.stats, m.url, { onlyIfUnlinked: true })) linked++;
    }
  }
  log(`  media items: ${linked} item(s) ${dryRun ? "would be " : ""}linked through cross-links`);
  return linked;
}
