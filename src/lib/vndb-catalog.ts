/**
 * Reads and writes for the local VNDB mirror (src/db/schema/vndb.ts). Pages only ever read
 * it; rows arrive from `pnpm sync:vndb` and from lookups people make (rememberVns).
 */
import "server-only";
import { and, eq, getTableColumns, inArray, isNotNull, sql } from "drizzle-orm";
import { db as defaultDb, type Db } from "@/db";
import { jitenDeckLinks, mediaItems, vndbVns } from "@/db/schema";
import type { VnRecord } from "@/lib/sources/vndb";

/** Every column but the key, taken from the incoming row. */
const overwrite = () =>
  Object.fromEntries(
    Object.entries(getTableColumns(vndbVns))
      .filter(([key]) => key !== "vndbId")
      .map(([key, column]) => [key, sql.raw(`excluded."${column.name}"`)]),
  );

export async function upsertVns(database: Db, records: VnRecord[]): Promise<number> {
  const unique = [...new Map(records.map((r) => [r.vndbId, r])).values()];
  if (!unique.length) return 0;
  await database.insert(vndbVns).values(unique).onConflictDoUpdate({ target: vndbVns.vndbId, set: overwrite() });
  return unique.length;
}

/** Fire-and-forget write-through after a live lookup. The mirror is a bonus: never fails the caller. */
export function rememberVns(records: VnRecord[], database: Db = defaultDb): void {
  if (!records.length) return;
  Promise.resolve()
    .then(() => upsertVns(database, records))
    .catch((err) => console.warn("[vndb] mirror write failed:", err instanceof Error ? err.message : err));
}

export async function getVnRecords(ids: string[], database: Db = defaultDb): Promise<Map<string, VnRecord>> {
  const wanted = [...new Set(ids)];
  if (!wanted.length) return new Map();
  const rows = await database.select().from(vndbVns).where(inArray(vndbVns.vndbId, wanted));
  return new Map(rows.map((r) => [r.vndbId, r]));
}

type Linkable = { source: string; sourceId: string | null; metadata: Record<string, unknown> | null };

/** The VNDB id behind a media item: its own, a stored VNDB link, or the one its Jiten deck links to. */
export async function vndbIdOf(item: Linkable, database: Db = defaultDb): Promise<string | null> {
  if (item.source === "vndb") return item.sourceId;
  const links = item.metadata?.links as Record<string, unknown> | undefined;
  const linked = typeof links?.vndb === "string" ? /vndb\.org\/(v\d{1,7})/.exec(links.vndb)?.[1] : null;
  if (linked) return linked;
  const jiten = item.metadata?.jiten as { deckId?: unknown; parentDeckId?: unknown } | undefined;
  const decks = [jiten?.parentDeckId, jiten?.deckId].filter((d): d is number => typeof d === "number");
  if (!decks.length) return null;
  const [row] = await database
    .select({ id: jitenDeckLinks.sourceId })
    .from(jitenDeckLinks)
    .where(and(inArray(jitenDeckLinks.deckId, decks), eq(jitenDeckLinks.source, "vndb"), isNotNull(jitenDeckLinks.sourceId)))
    .limit(1);
  return row?.id ?? null;
}

/** The mirrored VNDB entry for a visual novel's page, or null. Never calls VNDB. */
export async function getVnForItem(item: Linkable & { type: string }, database: Db = defaultDb): Promise<VnRecord | null> {
  if (item.type !== "visual_novel" && item.type !== "game") return null;
  const id = await vndbIdOf(item, database);
  return id ? ((await getVnRecords([id], database)).get(id) ?? null) : null;
}

/** Ids `pnpm sync:vndb` keeps fresh: everything Jiten links to and everything in media_items. */
export async function knownVndbIds(database: Db): Promise<string[]> {
  const [links, items] = await Promise.all([
    database.selectDistinct({ id: jitenDeckLinks.sourceId }).from(jitenDeckLinks).where(and(eq(jitenDeckLinks.source, "vndb"), isNotNull(jitenDeckLinks.sourceId))),
    database.select({ id: mediaItems.sourceId }).from(mediaItems).where(and(eq(mediaItems.source, "vndb"), isNotNull(mediaItems.sourceId))),
  ]);
  return [...new Set([...items, ...links].map((r) => r.id!).filter((id) => /^v\d{1,7}$/.test(id)))];
}
