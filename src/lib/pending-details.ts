import { and, asc, eq, sql } from "drizzle-orm";
import type { Db } from "@/db";
import { mediaItems, type MediaType } from "@/db/schema";
import { cacheGet, cacheSet } from "@/lib/cache-store";
import { upsertExternalItem } from "@/lib/media-upsert";
import { type LookupSource, lookupExternal, type SearchResult } from "@/lib/sources";

/**
 * When a source stops answering between finding a title and adding it: the search hit it
 * gave a moment earlier is kept (it is the source's own answer, never the caller's words),
 * so the title can still be added. The row is marked `detailsPending` and filled in from the
 * source by the nightly refresh; a fresh lookup replaces the metadata, mark included.
 */

const HIT_TTL_MS = 14 * 24 * 3600 * 1000;
const hitKey = (key: string) => `mcp:hit:v1:${key}`;

/** Remember what a search returned under each key it handed out. */
export async function rememberHits(hits: { key: string; result: SearchResult }[]): Promise<void> {
  await Promise.all(hits.map((h) => cacheSet(hitKey(h.key), h.result).catch(() => {})));
}

export async function rememberedHit(key: string): Promise<SearchResult | undefined> {
  return cacheGet<SearchResult>(hitKey(key), HIT_TTL_MS).catch(() => undefined);
}

/** Add a title from its remembered search hit, marked for the refresh to complete. */
export async function upsertPending(db: Db, hit: SearchResult, userId: string) {
  return upsertExternalItem(db, { ...hit, metadata: { ...(hit.metadata ?? {}), detailsPending: true } }, userId);
}

/**
 * Fill in rows added while their source was down: one lookup each, oldest first. A source
 * that still doesn't answer leaves the row for the next run; one with no such title any more
 * just drops the mark, keeping what the search said.
 */
export async function refreshPendingItems(db: Db, { limit = 40 }: { limit?: number } = {}): Promise<{ filled: number; still_pending: number; gone: number }> {
  const rows = await db
    .select({ id: mediaItems.id, type: mediaItems.type, source: mediaItems.source, sourceId: mediaItems.sourceId, createdBy: mediaItems.createdBy })
    .from(mediaItems)
    .where(sql`(${mediaItems.metadata}->>'detailsPending')::boolean is true`)
    .orderBy(asc(mediaItems.createdAt))
    .limit(limit);
  let filled = 0;
  let stillPending = 0;
  let gone = 0;
  for (const r of rows) {
    if (!r.sourceId) continue;
    const fresh = await lookupExternal(r.source as LookupSource, r.sourceId, r.type as MediaType).catch(() => undefined);
    if (fresh === undefined) {
      stillPending++;
      continue;
    }
    if (fresh === null) {
      gone++;
      await db
        .update(mediaItems)
        .set({ metadata: sql`${mediaItems.metadata} - 'detailsPending'` })
        .where(and(eq(mediaItems.id, r.id)));
      continue;
    }
    await upsertExternalItem(db, fresh, r.createdBy ?? "");
    filled++;
  }
  return { filled, still_pending: stillPending, gone };
}
