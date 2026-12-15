/**
 * The VNDB mirror sync behind `pnpm sync:vndb` (scripts/sync-vndb.ts). Runs as a CLI only.
 * Two requests per batch (entries, then their Japanese releases), one at a time with a
 * fixed gap, backing off on 429/5xx. Incremental: rows younger than --max-age-days are
 * skipped, so an interrupted run carries on where it stopped when started again.
 */
import "server-only";
import { eq, inArray, sql } from "drizzle-orm";
import type { Db } from "@/db";
import { mediaItems, mediaListItems, mediaLists, vndbVns } from "@/db/schema";
import { preservingMetadataSql } from "@/lib/media-upsert";
import { directTransport, fetchTopVnIds, fetchVnRecords, VndbHttpError, type VndbTransport, vnCover, vnMetadata, type VnRecord } from "@/lib/sources/vndb";
import { knownVndbIds, upsertVns } from "@/lib/vndb-catalog";

export interface VndbSyncOptions {
  delayMs: number;
  maxAgeDays: number;
  batch: number;
  top: number;
  limit: number | null;
  dryRun: boolean;
  refreshMediaItems: boolean;
  help: boolean;
}

export const VNDB_SYNC_USAGE = `pnpm sync:vndb [options]
  --max-age-days <n>   refetch rows older than this (default 14; 0 = everything)
  --top <n>            also mirror the n most-voted Japanese VNs (default 500)
  --batch <n>          VNs per request, 1-100 (default 50)
  --delay-ms <n>       gap between requests (default 500)
  --limit <n>          stop after n VNs; the rest are picked up next run
  --no-media-items     don't refresh media_items afterwards
  --dry-run            fetch one batch, write nothing`;

export function parseVndbSyncArgs(argv: string[]): VndbSyncOptions {
  const o: VndbSyncOptions = { delayMs: 500, maxAgeDays: 14, batch: 50, top: 500, limit: null, dryRun: false, refreshMediaItems: true, help: false };
  for (let i = 0; i < argv.length; i++) {
    const [flag, inline] = argv[i].split("=", 2);
    const num = (min: number, max: number) => {
      const raw = inline ?? argv[++i];
      const n = Number(raw);
      if (!raw || !Number.isInteger(n) || n < min || n > max) throw new Error(`${flag} needs a whole number from ${min} to ${max}`);
      return n;
    };
    if (flag === "--max-age-days") o.maxAgeDays = num(0, 3650);
    else if (flag === "--top") o.top = num(0, 5000);
    else if (flag === "--batch") o.batch = num(1, 100);
    else if (flag === "--delay-ms") o.delayMs = num(0, 60_000);
    else if (flag === "--limit") o.limit = num(1, 1_000_000);
    else if (flag === "--no-media-items") o.refreshMediaItems = false;
    else if (flag === "--dry-run") o.dryRun = true;
    else if (flag === "--help" || flag === "-h") o.help = true;
    else throw new Error(`Unknown option ${flag}`);
  }
  return o;
}

const MAX_RETRIES = 6;
const realSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** One request at a time, `delayMs` apart, with exponential backoff that honours Retry-After. */
export function pacedTransport(delayMs: number, deps: { inner?: VndbTransport; sleep?: (ms: number) => Promise<void>; log?: (line: string) => void } = {}): VndbTransport {
  const inner = deps.inner ?? directTransport;
  const sleep = deps.sleep ?? realSleep;
  let first = true;
  return {
    async post<T>(endpoint: "vn" | "release", body: Record<string, unknown>) {
      if (!first) await sleep(delayMs);
      first = false;
      for (let attempt = 0; ; attempt++) {
        try {
          return await inner.post<T>(endpoint, body);
        } catch (err) {
          const http = err instanceof VndbHttpError ? err : null;
          const retryable = !http || http.status === 429 || http.status >= 500;
          if (!retryable || attempt >= MAX_RETRIES) throw err;
          const wait = http?.retryAfterMs ?? Math.min(60_000, 1000 * 2 ** attempt);
          deps.log?.(`  ${err instanceof Error ? err.message : err}; retry ${attempt + 1}/${MAX_RETRIES} in ${Math.round(wait / 1000)}s`);
          await sleep(wait);
        }
      }
    },
  };
}

/**
 * Rewrites metadata, cover and year of the media items for these VNs, keeping what other
 * people attached (Jiten stats, links), and flags lists that now hold an 18+ title.
 */
export async function refreshVnMediaItems(db: Db, records: VnRecord[]): Promise<number> {
  let updated = 0;
  for (const vn of records) {
    const rows = await db
      .update(mediaItems)
      .set({ metadata: preservingMetadataSql(vnMetadata(vn)), coverUrl: sql`coalesce(${vnCover(vn)}, ${mediaItems.coverUrl})`, year: vn.releaseYear })
      .where(sql`${mediaItems.source} = 'vndb' and ${mediaItems.sourceId} = ${vn.vndbId}`)
      .returning({ id: mediaItems.id });
    updated += rows.length;
    if (vn.isAdult && rows.length) {
      const lists = db.select({ id: mediaListItems.listId }).from(mediaListItems).where(eq(mediaListItems.mediaItemId, rows[0].id));
      await db.update(mediaLists).set({ isNsfw: true }).where(inArray(mediaLists.id, lists));
    }
  }
  return updated;
}

export interface VndbSyncReport {
  candidates: number;
  stale: number;
  fetched: number;
  missing: number;
  mediaItems: number;
  aborted: boolean;
}

export async function runVndbSync(
  db: Db,
  opts: VndbSyncOptions,
  deps: { transport?: VndbTransport; log?: (line: string) => void; signal?: AbortSignal; now?: () => Date } = {},
): Promise<VndbSyncReport> {
  const log = deps.log ?? (() => {});
  const now = deps.now ?? (() => new Date());
  const transport = deps.transport ?? pacedTransport(opts.delayMs, { log });

  const known = await knownVndbIds(db);
  const top = opts.top ? await fetchTopVnIds(opts.top, transport) : [];
  const candidates = [...new Set([...known, ...top])];
  const synced = new Map((await db.select({ id: vndbVns.vndbId, at: vndbVns.syncedAt }).from(vndbVns)).map((r) => [r.id, r.at.getTime()]));
  const cutoff = now().getTime() - opts.maxAgeDays * 86_400_000;
  let stale = candidates.filter((id) => opts.maxAgeDays === 0 || (synced.get(id) ?? 0) < cutoff);
  const report: VndbSyncReport = { candidates: candidates.length, stale: stale.length, fetched: 0, missing: 0, mediaItems: 0, aborted: false };
  log(`${known.length} linked + ${top.length} most-voted = ${candidates.length} VNs, ${stale.length} to fetch`);
  if (opts.limit) stale = stale.slice(0, opts.limit);

  for (let i = 0; i < stale.length; i += opts.batch) {
    if (deps.signal?.aborted) {
      report.aborted = true;
      break;
    }
    const ids = stale.slice(i, i + opts.batch);
    const records = await fetchVnRecords(ids, transport);
    report.fetched += records.length;
    report.missing += ids.length - records.length;
    if (opts.dryRun) {
      log(`dry run: ${records.slice(0, 5).map((r) => `${r.vndbId} ${r.title}${r.isAdult ? " (18+)" : ""}`).join(", ")}…`);
      break;
    }
    await upsertVns(db, records);
    if (opts.refreshMediaItems) report.mediaItems += await refreshVnMediaItems(db, records);
    log(`${Math.min(i + opts.batch, stale.length)}/${stale.length}`);
  }
  return report;
}
