/**
 * What a visual novel's page may show one viewer, worked out on the server so nothing
 * hidden is ever sent: explicit screenshots and sexual tags only leave here for members
 * who turned 18+ titles on, and an 18+ work shows a safe viewer no screenshots at all.
 */
import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import { db as defaultDb, type Db } from "@/db";
import { mediaItems, type VnScreenshot, type VnTag } from "@/db/schema";
import { markAdultCover } from "@/lib/adult-cover";
import { platformLabel, VN_LENGTH_LABELS } from "@/lib/discover-filters";
import { allowsAdult, type NsfwMode } from "@/lib/nsfw";
import { isExplicitImage, type VnRecord } from "@/lib/sources/vndb";
import { titlePath } from "@/lib/title-path";
import { getVnRecords } from "@/lib/vndb-catalog";

export interface VnRelationView {
  id: string;
  title: string;
  label: string;
  /** Its public page here, when someone has added it. */
  path: string | null;
}

export interface VnView {
  vndbId: string;
  voice: string | null;
  length: string | null;
  platforms: string[];
  engines: string[];
  freeware: boolean;
  trial: boolean;
  tags: { content: VnTag[]; technical: VnTag[]; sexual: VnTag[] };
  /** Explicit ones carry the #adult mark, so they blur like covers do. */
  screenshots: { url: string; thumbnail: string }[];
  relations: VnRelationView[];
}

const RELATION_LABELS: Record<string, string> = { preq: "Prequel", seq: "Sequel", fan: "Fandisc", side: "Side story", par: "Parent story", orig: "Original game", alt: "Alternative version" };
const RELATION_ORDER = Object.keys(RELATION_LABELS);
const VOICE = ["Unvoiced", "Voiced in 18+ scenes only", "Partially voiced", "Fully voiced"];

export function visibleScreenshots(vn: Pick<VnRecord, "screenshots" | "isAdult">, mode: NsfwMode): { url: string; thumbnail: string }[] {
  if (!allowsAdult(mode)) return vn.isAdult ? [] : vn.screenshots.filter((s) => !isExplicitImage(s)).map(({ url, thumbnail }) => ({ url, thumbnail }));
  const mark = (s: VnScreenshot, url: string) => (isExplicitImage(s) ? markAdultCover(url)! : url);
  return vn.screenshots.map((s) => ({ url: mark(s, s.url), thumbnail: mark(s, s.thumbnail) }));
}

export function visibleTags(tags: VnTag[], mode: NsfwMode): VnView["tags"] {
  const of = (c: VnTag["category"]) => tags.filter((t) => t.category === c).slice(0, 24);
  return { content: of("cont"), technical: of("tech"), sexual: allowsAdult(mode) ? of("ero") : [] };
}

function lengthLabel(vn: Pick<VnRecord, "lengthBucket" | "lengthMinutes">): string | null {
  const hours = vn.lengthMinutes ? `~${Math.max(1, Math.round(vn.lengthMinutes / 60))} h` : null;
  const bucket = vn.lengthBucket ? VN_LENGTH_LABELS[vn.lengthBucket]?.replace(/ \(.*/, "") : null;
  return bucket && hours ? `${bucket}, ${hours}` : (hours ?? (vn.lengthBucket ? VN_LENGTH_LABELS[vn.lengthBucket] : null));
}

export async function buildVnView(vn: VnRecord, mode: NsfwMode, database: Db = defaultDb): Promise<VnView> {
  // Fan works relate themselves to everything; only official relations are the series.
  const related = vn.relations.filter((r) => r.official && RELATION_LABELS[r.relation]).slice(0, 20);
  const ids = related.map((r) => r.id);
  const [known, items] = await Promise.all([
    allowsAdult(mode) ? null : getVnRecords(ids, database),
    ids.length
      ? database
          .select({ id: mediaItems.id, slug: mediaItems.slug, title: mediaItems.title, titleNative: mediaItems.titleNative, sourceId: mediaItems.sourceId, metadata: mediaItems.metadata })
          .from(mediaItems)
          .where(and(eq(mediaItems.source, "vndb"), inArray(mediaItems.sourceId, ids)))
      : [],
  ]);
  return {
    vndbId: vn.vndbId,
    voice: vn.voicedLevel ? VOICE[vn.voicedLevel - 1] : null,
    length: lengthLabel(vn),
    platforms: vn.platforms.map(platformLabel),
    engines: vn.engines,
    freeware: vn.isFreeware,
    trial: vn.hasTrial,
    tags: visibleTags(vn.tags, mode),
    screenshots: visibleScreenshots(vn, mode),
    relations: related
      .filter((r) => !known?.get(r.id)?.isAdult)
      .sort((a, b) => RELATION_ORDER.indexOf(a.relation) - RELATION_ORDER.indexOf(b.relation))
      .map((r) => {
        const item = items.find((i) => i.sourceId === r.id && i.metadata?.adult !== true);
        return { id: r.id, title: r.title, label: RELATION_LABELS[r.relation], path: item ? titlePath(item) : null };
      }),
  };
}

/**
 * How many kanji a member has studied against how many a title uses. Counts only: which
 * kanji a title uses isn't known, so this never claims a coverage percentage.
 */
export function kanjiFit(studied: number, unique: number | null | undefined, characters?: number | null): string | null {
  if (!studied || !unique) return null;
  const n = (v: number) => v.toLocaleString("en-US");
  const verdict = studied >= unique ? "more than it uses" : studied >= unique * 0.75 ? "close to what it uses" : studied >= unique * 0.4 ? "around half of what it uses" : "well short of what it uses";
  const density = characters && characters > 0 ? `, about one new kanji every ${n(Math.max(1, Math.round(characters / unique)))} characters` : "";
  return `You've studied ${n(studied)} kanji, ${verdict} (${n(unique)}${density}).`;
}
