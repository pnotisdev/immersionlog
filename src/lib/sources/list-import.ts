import "server-only";
import { load } from "cheerio";
import type { EntryStatus, MediaType } from "@/db/schema";
import type { ExternalItemInput } from "@/lib/media-upsert";
import { cleanDescription, FETCH_TIMEOUT_MS } from "./types";

const ANILIST_ENDPOINT = "https://graphql.anilist.co";
const MAX_IMPORT_ITEMS = 250;

const ANILIST_MEDIA_FIELDS = /* GraphQL */ `
  id
  idMal
  type
  isAdult
  title { romaji english native }
  coverImage { large }
  bannerImage
  episodes
  chapters
  volumes
  duration
  format
  startDate { year }
  siteUrl
  description(asHtml: false)
`;

const LIST_COLLECTION_QUERY = /* GraphQL */ `
  query UserList($userName: String, $type: MediaType) {
    MediaListCollection(userName: $userName, type: $type) {
      user {
        mediaListOptions {
          scoreFormat
        }
      }
      lists {
        entries {
          status
          score
          progress
          media {
            ${ANILIST_MEDIA_FIELDS}
          }
        }
      }
    }
  }
`;

const BY_MAL_IDS_QUERY = /* GraphQL */ `
  query ByMalIds($ids: [Int], $type: MediaType) {
    Page(perPage: 50) {
      media(idMal_in: $ids, type: $type) {
        ${ANILIST_MEDIA_FIELDS}
      }
    }
  }
`;

interface AniListMediaNode {
  id: number;
  idMal: number | null;
  type: "ANIME" | "MANGA";
  isAdult: boolean | null;
  title: { romaji: string | null; english: string | null; native: string | null };
  coverImage: { large: string | null } | null;
  bannerImage: string | null;
  episodes: number | null;
  chapters: number | null;
  volumes: number | null;
  duration: number | null;
  format: string | null;
  startDate: { year: number | null } | null;
  siteUrl: string | null;
  description: string | null;
}

interface AniListCollectionResponse {
  data?: {
    MediaListCollection?: {
      user?: { mediaListOptions?: { scoreFormat?: string | null } | null } | null;
      lists?: {
        entries?: {
          status: string;
          score: number | null;
          progress: number | null;
          media: AniListMediaNode | null;
        }[];
      }[];
    } | null;
  };
  errors?: { message?: string }[];
}

export interface ImportedListEntry {
  item: ExternalItemInput;
  status: EntryStatus;
  progress: number;
  rating: number | null;
}

function toExternalItem(m: AniListMediaNode): ExternalItemInput {
  const mediaType: MediaType = m.type === "ANIME" ? "anime" : m.format === "NOVEL" ? "light_novel" : "manga";
  const title = m.title.english ?? m.title.romaji ?? m.title.native ?? `AniList #${m.id}`;
  let totalAmount: number | null = null;
  let totalUnit: ExternalItemInput["totalUnit"] = null;
  if (mediaType === "anime" && m.episodes) {
    totalAmount = m.episodes;
    totalUnit = "episodes";
  } else if (mediaType === "manga" && m.chapters) {
    totalAmount = m.chapters;
    totalUnit = "chapters";
  } else if (mediaType === "light_novel" && m.volumes) {
    totalAmount = m.volumes;
    totalUnit = "volumes";
  }
  return {
    source: "anilist",
    sourceId: String(m.id),
    mediaType,
    title,
    titleNative: m.title.native,
    coverUrl: m.coverImage?.large ?? null,
    bannerUrl: m.bannerImage,
    year: m.startDate?.year ?? null,
    description: cleanDescription(m.description),
    externalUrl: m.siteUrl,
    totalAmount,
    totalUnit,
    metadata: {
      format: m.format,
      romaji: m.title.romaji,
      ...(mediaType === "anime" && m.duration ? { episodeMinutes: m.duration } : {}),
      ...(m.isAdult ? { adult: true } : {}),
    },
  };
}

function mapAniListStatus(status: string): EntryStatus {
  switch (status) {
    case "CURRENT":
    case "REPEATING":
      return "active";
    case "COMPLETED":
      return "finished";
    case "PAUSED":
      return "paused";
    case "DROPPED":
      return "dropped";
    default:
      return "planning";
  }
}

function normalizeAniListScore(score: number | null | undefined, scoreFormat: string | null | undefined): number | null {
  if (!score || score <= 0) return null;
  let scaled = score;
  if (scoreFormat === "POINT_100") scaled = Math.round(score / 10);
  else if (scoreFormat === "POINT_5") scaled = Math.round(score * 2);
  else if (scoreFormat === "POINT_3") scaled = Math.round(score * 3.33);
  else scaled = Math.round(score);
  return Math.max(1, Math.min(10, scaled));
}

const STATUS_PRIORITY: Record<EntryStatus, number> = {
  active: 0,
  finished: 1,
  paused: 2,
  dropped: 3,
  planning: 4,
};

async function fetchAniListCollection(userName: string, type: "ANIME" | "MANGA"): Promise<ImportedListEntry[]> {
  const res = await fetch(ANILIST_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ query: LIST_COLLECTION_QUERY, variables: { userName, type } }),
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (res.status === 404) return [];
  if (!res.ok) throw new Error(`AniList responded ${res.status}`);
  const json = (await res.json()) as AniListCollectionResponse;
  if (!json.data?.MediaListCollection) {
    const msg = json.errors?.[0]?.message;
    if (msg && /not found/i.test(msg)) return [];
    if (msg) throw new Error(msg);
    return [];
  }
  const scoreFormat = json.data.MediaListCollection.user?.mediaListOptions?.scoreFormat;
  const out: ImportedListEntry[] = [];
  for (const list of json.data.MediaListCollection.lists ?? []) {
    for (const e of list.entries ?? []) {
      if (!e.media) continue;
      const item = toExternalItem(e.media);
      out.push({
        item,
        status: mapAniListStatus(e.status),
        progress: Math.max(0, Math.floor(e.progress ?? 0)),
        rating: normalizeAniListScore(e.score, scoreFormat),
      });
    }
  }
  return out;
}

/** Fetches a public AniList user's anime, manga, and light novel lists (capped at 250 items). */
export async function fetchAniListUserList(username: string, includePlanning = true): Promise<ImportedListEntry[]> {
  const clean = username.trim().replace(/^@/, "");
  if (!clean || clean.length > 60) throw new Error("Enter a valid AniList username.");
  const [anime, manga] = await Promise.all([
    fetchAniListCollection(clean, "ANIME"),
    fetchAniListCollection(clean, "MANGA"),
  ]);
  const merged = [...anime, ...manga].filter((e) => includePlanning || e.status !== "planning");
  // Deduplicate by (sourceId, status) and prioritize active/finished items.
  const byId = new Map<string, ImportedListEntry>();
  for (const entry of merged) {
    const prev = byId.get(entry.item.sourceId);
    if (!prev || STATUS_PRIORITY[entry.status] < STATUS_PRIORITY[prev.status]) {
      byId.set(entry.item.sourceId, entry);
    }
  }
  return [...byId.values()]
    .sort((a, b) => STATUS_PRIORITY[a.status] - STATUS_PRIORITY[b.status])
    .slice(0, MAX_IMPORT_ITEMS);
}

export interface MalParsedEntry {
  malId: number;
  kind: "ANIME" | "MANGA";
  title: string;
  status: EntryStatus;
  progress: number;
  rating: number | null;
}

function mapMalStatus(raw: string): EntryStatus {
  const s = raw.trim().toLowerCase();
  if (s === "watching" || s === "reading") return "active";
  if (s === "completed") return "finished";
  if (s === "on-hold") return "paused";
  if (s === "dropped") return "dropped";
  return "planning";
}

/** Parses an exported MyAnimeList XML file (<anime> or <manga> list). */
export function parseMalXml(xml: string): MalParsedEntry[] {
  const $ = load(xml, { xml: true });
  const out: MalParsedEntry[] = [];

  $("anime").each((_, el) => {
    const malId = Number($(el).find("series_animedb_id").first().text().trim());
    const title = $(el).find("series_title").first().text().trim();
    if (!Number.isInteger(malId) || malId <= 0 || !title) return;
    const progress = Math.max(0, Math.floor(Number($(el).find("my_watched_episodes").first().text().trim()) || 0));
    const score = Number($(el).find("my_score").first().text().trim()) || 0;
    out.push({
      malId,
      kind: "ANIME",
      title,
      status: mapMalStatus($(el).find("my_status").first().text()),
      progress,
      rating: score >= 1 && score <= 10 ? Math.round(score) : null,
    });
  });

  $("manga").each((_, el) => {
    const malId = Number($(el).find("manga_mangadb_id").first().text().trim());
    const title = $(el).find("manga_title").first().text().trim();
    if (!Number.isInteger(malId) || malId <= 0 || !title) return;
    const progress = Math.max(0, Math.floor(Number($(el).find("my_read_chapters").first().text().trim()) || 0));
    const score = Number($(el).find("my_score").first().text().trim()) || 0;
    out.push({
      malId,
      kind: "MANGA",
      title,
      status: mapMalStatus($(el).find("my_status").first().text()),
      progress,
      rating: score >= 1 && score <= 10 ? Math.round(score) : null,
    });
  });

  return out;
}

async function fetchAniListByMalIds(ids: number[], type: "ANIME" | "MANGA"): Promise<Map<number, AniListMediaNode>> {
  const map = new Map<number, AniListMediaNode>();
  for (let i = 0; i < ids.length; i += 50) {
    const batch = ids.slice(i, i + 50);
    const res = await fetch(ANILIST_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ query: BY_MAL_IDS_QUERY, variables: { ids: batch, type } }),
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (!res.ok) continue;
    const json = (await res.json()) as { data?: { Page?: { media?: AniListMediaNode[] } } };
    for (const m of json.data?.Page?.media ?? []) {
      if (m.idMal) map.set(m.idMal, m);
    }
  }
  return map;
}

/** Resolves parsed MAL entries to AniList metadata in batches of 50. */
export async function resolveMalList(
  entries: MalParsedEntry[],
  includePlanning = true,
): Promise<{ matched: ImportedListEntry[]; unmatched: number }> {
  const filtered = entries
    .filter((e) => includePlanning || e.status !== "planning")
    .sort((a, b) => STATUS_PRIORITY[a.status] - STATUS_PRIORITY[b.status])
    .slice(0, MAX_IMPORT_ITEMS);

  const animeIds = [...new Set(filtered.filter((e) => e.kind === "ANIME").map((e) => e.malId))];
  const mangaIds = [...new Set(filtered.filter((e) => e.kind === "MANGA").map((e) => e.malId))];

  const [animeMap, mangaMap] = await Promise.all([
    animeIds.length ? fetchAniListByMalIds(animeIds, "ANIME") : Promise.resolve(new Map<number, AniListMediaNode>()),
    mangaIds.length ? fetchAniListByMalIds(mangaIds, "MANGA") : Promise.resolve(new Map<number, AniListMediaNode>()),
  ]);

  const matched: ImportedListEntry[] = [];
  let unmatched = 0;
  for (const e of filtered) {
    const node = e.kind === "ANIME" ? animeMap.get(e.malId) : mangaMap.get(e.malId);
    if (!node) {
      unmatched++;
      continue;
    }
    matched.push({
      item: toExternalItem(node),
      status: e.status,
      progress: e.progress,
      rating: e.rating,
    });
  }
  return { matched, unmatched };
}
