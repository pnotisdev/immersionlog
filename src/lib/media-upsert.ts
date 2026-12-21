import "server-only";
import { and, eq, sql } from "drizzle-orm";
import type { Db } from "@/db";
import { findJitenMatch, findJitenYouTubeChannelFallback } from "@/lib/jiten-catalog";
import { dayKey } from "@/lib/dates";
import { MEDIA_TYPE_META } from "@/lib/media";
import { generateUniqueSlug } from "@/lib/media-slug";
import type { JitenStats } from "@/lib/sources/types";
import { type EntryStatus, libraryEntries, type MediaSource, type MediaType, mediaItems, type Unit } from "@/db/schema";

/** The row shape both addFromSearch (client-supplied hit) and addFromUrl (server import) insert. */
export interface ExternalItemInput {
  source: Exclude<MediaSource, "manual">;
  sourceId: string;
  mediaType: MediaType;
  title: string;
  titleNative: string | null;
  coverUrl: string | null;
  bannerUrl?: string | null;
  year: number | null;
  description: string | null;
  externalUrl: string | null;
  totalAmount: number | null;
  totalUnit: Unit | null;
  metadata?: Record<string, unknown>;
}

/**
 * Metadata on conflict: the fresh source metadata wins, except for enrichment other
 * users attached to this shared row: `jiten` stats (and the `jitenUnlinked` marker
 * removeJitenLink leaves) survive, and `links` are merged key by key (existing keys
 * win, so a user's Jiten link isn't replaced by a source's cross-link). A plain `||`
 * would replace the whole `links` object instead.
 */
export function preservingMetadataSql(fresh: Record<string, unknown> | undefined) {
  const next = JSON.stringify(fresh ?? {});
  return sql`${next}::jsonb || jsonb_strip_nulls(jsonb_build_object(
    'lengthSeconds', coalesce(${next}::jsonb->'lengthSeconds', ${mediaItems.metadata}->'lengthSeconds'),
    'jiten', ${mediaItems.metadata}->'jiten',
    'jitenUnlinked', ${mediaItems.metadata}->'jitenUnlinked',
    'transcriptAnalysis', ${mediaItems.metadata}->'transcriptAnalysis',
    'japaneseAudio', ${mediaItems.metadata}->'japaneseAudio',
    'links', nullif(coalesce(${next}::jsonb->'links', '{}'::jsonb) || coalesce(${mediaItems.metadata}->'links', '{}'::jsonb), '{}'::jsonb)
  ))`;
}

/**
 * Insert-or-update a shared external item on (source, source_id). A source that has no
 * total keeps whatever total the row already had (a Jiten character count, or a length
 * a user filled in) instead of wiping it; a source that has one still wins. Then, if
 * the row has no Jiten stats yet, the local Jiten mirror is asked for a deck that links
 * to the same (source, source_id) (autoLinkJiten).
 */
export async function upsertExternalItem(db: Db, r: ExternalItemInput, userId: string): Promise<{ id: string; slug: string | null }> {
  const existingRow = await db.query.mediaItems.findFirst({
    where: and(eq(mediaItems.source, r.source), eq(mediaItems.sourceId, r.sourceId)),
    columns: { id: true, slug: true },
  });
  const slug =
    existingRow?.slug ??
    (await generateUniqueSlug(db, {
      id: existingRow?.id,
      title: r.title,
      titleNative: r.titleNative,
      type: r.mediaType,
      year: r.year,
      source: r.source,
      metadata: r.metadata,
      excludeId: existingRow?.id,
    }));

  const [item] = await db
    .insert(mediaItems)
    .values({
      slug,
      type: r.mediaType,
      title: r.title,
      titleNative: r.titleNative,
      coverUrl: r.coverUrl,
      bannerUrl: r.bannerUrl ?? null,
      year: r.year,
      description: r.description,
      externalUrl: r.externalUrl,
      source: r.source,
      sourceId: r.sourceId,
      totalAmount: r.totalAmount,
      totalUnit: r.totalUnit,
      metadata: r.metadata,
      createdBy: userId,
    })
    .onConflictDoUpdate({
      target: [mediaItems.source, mediaItems.sourceId],
      set: {
        slug: sql`coalesce(${mediaItems.slug}, ${slug})`,
        title: r.title,
        titleNative: r.titleNative,
        coverUrl: r.coverUrl,
        bannerUrl: r.bannerUrl ?? null,
        year: r.year,
        description: r.description,
        externalUrl: r.externalUrl,
        totalAmount: sql`coalesce(excluded.total_amount, ${mediaItems.totalAmount})`,
        totalUnit: sql`case when excluded.total_amount is null then ${mediaItems.totalUnit} else excluded.total_unit end`,
        metadata: preservingMetadataSql(r.metadata),
      },
    })
    .returning({
      id: mediaItems.id,
      slug: mediaItems.slug,
      type: mediaItems.type,
      source: mediaItems.source,
      sourceId: mediaItems.sourceId,
      totalAmount: mediaItems.totalAmount,
      totalUnit: mediaItems.totalUnit,
      metadata: mediaItems.metadata,
    });
  try {
    await autoLinkJiten(db, item);
  } catch (err) {
    // Enrichment is a bonus: never fail an import over it (e.g. the mirror's migration
    // isn't applied yet). Logged once per process.
    if (!autoLinkWarned) console.warn("[jiten] auto-link skipped:", err instanceof Error ? err.message : err);
    autoLinkWarned = true;
  }
  return { id: item.id, slug: item.slug };
}

let autoLinkWarned = false;

type ItemRow = typeof mediaItems.$inferSelect;
type LinkableItem = Pick<ItemRow, "id" | "type" | "totalAmount" | "totalUnit">;

/** Items whose Jiten stats may be filled in automatically: external, not a Jiten deck itself. */
const AUTO_LINK_SKIP: readonly MediaSource[] = ["manual", "jiten"];

/**
 * Attach Jiten stats from the local mirror when a deck's cross-links name this item's
 * (source, source_id), e.g. a Jiten anime deck linking anilist.co/anime/154587. Skips
 * rows that already have stats (a user's link always wins) or that a user unlinked on
 * purpose (`jitenUnlinked`). Returns the stats it attached, if any.
 */
export async function autoLinkJiten(
  db: Db,
  item: LinkableItem & Pick<ItemRow, "source" | "sourceId" | "metadata">,
): Promise<JitenStats | null> {
  if (AUTO_LINK_SKIP.includes(item.source) || !item.sourceId) return null;
  const md = item.metadata ?? {};
  if (md.jiten || md.jitenUnlinked) return null;
  let match = await findJitenMatch(db, item.source, item.sourceId, item.type);
  if (!match && item.source === "youtube" && !item.sourceId.startsWith("channel:") && !item.sourceId.startsWith("playlist:")) {
    match = await findJitenYouTubeChannelFallback(db, {
      channelId: typeof md.channelId === "string" ? md.channelId : null,
      channelName: typeof md.channel === "string" ? md.channel : null,
    });
  }
  if (!match) return null;
  const applied = await applyJitenLink(db, item, match.stats, match.url, { onlyIfUnlinked: true });
  return applied ? match.stats : null;
}

/**
 * Create the library entry if the user doesn't have one yet. `tz` decides which day an
 * active or finished entry is dated; planned ones have no date.
 */
export async function ensureEntry(
  db: Db,
  userId: string,
  mediaItemId: string,
  status: EntryStatus,
  progressUnit: Unit | null,
  tz = "UTC",
) {
  const today = dayKey(new Date(), tz);
  await db
    .insert(libraryEntries)
    .values({
      userId,
      mediaItemId,
      status,
      progressUnit,
      startedAt: status === "active" ? today : null,
      finishedAt: status === "finished" ? today : null,
    })
    .onConflictDoNothing({ target: [libraryEntries.userId, libraryEntries.mediaItemId] });
}

/** Would applyJitenLink set the total to the character count? */
export function jitenFillsTotal(item: Pick<ItemRow, "type" | "totalAmount" | "totalUnit">, jiten: JitenStats): boolean {
  if (jiten.channelBaseline || item.type === "youtube" || item.type === "podcast") return false;
  const unit = MEDIA_TYPE_META[item.type].defaultUnit;
  return jiten.characterCount != null && (unit === "characters" || unit === null) && (item.totalAmount == null || item.totalUnit === "characters");
}

/**
 * Merge Jiten stats into a shared item without touching anything else in metadata
 * (episodeMinutes etc.): `jiten` is replaced, `links.jiten` set, other links kept, and
 * a `jitenUnlinked` marker cleared. The total becomes the character count only for
 * types where characters are a sensible unit (VNs; types with no natural unit) and only
 * when the item had no total or already counted characters, so API-sourced lengths
 * stay authoritative. `onlyIfUnlinked` (automatic enrichment) leaves the row alone if
 * stats or the marker appeared meanwhile. Returns whether the row was updated.
 */
export async function applyJitenLink(
  db: Db,
  item: LinkableItem,
  jiten: JitenStats,
  deckUrl: string,
  opts: { onlyIfUnlinked?: boolean } = {},
): Promise<boolean> {
  const fillTotal = jitenFillsTotal(item, jiten);
  const updated = await db
    .update(mediaItems)
    .set({
      metadata: sql`(coalesce(${mediaItems.metadata}, '{}'::jsonb) - 'jitenUnlinked') || jsonb_build_object(
        'jiten', ${JSON.stringify(jiten)}::jsonb,
        'links', coalesce(${mediaItems.metadata}->'links', '{}'::jsonb) || ${JSON.stringify({ jiten: deckUrl })}::jsonb
      )`,
      ...(fillTotal ? { totalAmount: jiten.characterCount!, totalUnit: "characters" as const } : {}),
    })
    .where(
      and(
        eq(mediaItems.id, item.id),
        opts.onlyIfUnlinked
          ? sql`${mediaItems.metadata}->'jiten' is null and coalesce((${mediaItems.metadata}->>'jitenUnlinked')::boolean, false) = false`
          : undefined,
      ),
    )
    .returning({ id: mediaItems.id });
  return updated.length > 0;
}

/**
 * Undo applyJitenLink, including a character total that only came from the link. Leaves
 * `jitenUnlinked: true` so automatic enrichment (autoLinkJiten, `pnpm sync:jiten
 * --refresh-media-items`) doesn't put back a deck someone removed on purpose; linking a
 * deck by hand clears it.
 */
export async function removeJitenLink(db: Db, item: ItemRow): Promise<void> {
  const linked = (item.metadata?.jiten as JitenStats | undefined)?.characterCount;
  const clearTotal = item.source !== "jiten" && item.totalUnit === "characters" && linked != null && item.totalAmount === linked;
  await db
    .update(mediaItems)
    .set({
      metadata: sql`(coalesce(${mediaItems.metadata}, '{}'::jsonb) - 'jiten' - 'links') || jsonb_strip_nulls(jsonb_build_object(
        'links', nullif(coalesce(${mediaItems.metadata}->'links', '{}'::jsonb) - 'jiten', '{}'::jsonb),
        'jitenUnlinked', true
      ))`,
      ...(clearTotal ? { totalAmount: null, totalUnit: null } : {}),
    })
    .where(eq(mediaItems.id, item.id));
}
