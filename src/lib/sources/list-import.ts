import "server-only";
import { load } from "cheerio";
import type { EntryStatus, MediaType } from "@/db/schema";
import { markAdultCover, markCover } from "@/lib/adult-cover";
import type { ExternalItemInput } from "@/lib/media-upsert";
import { IMPORT_HOSTS } from "./hosts";
import { absUrl, firstInt } from "./html";
import { safeFetchJson, safeFetchText } from "./http";
import { getVnRecords, rememberVns } from "@/lib/vndb-catalog";
import { parseAniListFuzzyDate, parseIsoDateString, parseMalDateString } from "@/lib/import-hours";
import { cleanDescription, FETCH_TIMEOUT_MS, ImportError } from "./types";
import { fetchVnRecords, type VnRecord, vnToResult } from "./vndb";

const ANILIST_ENDPOINT = "https://graphql.anilist.co";
const MAX_IMPORT_ITEMS = 1000;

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
          repeat
          startedAt { year month day }
          completedAt { year month day }
          updatedAt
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
          repeat?: number | null;
          startedAt?: { year?: number | null; month?: number | null; day?: number | null } | null;
          completedAt?: { year?: number | null; month?: number | null; day?: number | null } | null;
          updatedAt?: number | null;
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
  startedAt?: string | null;
  finishedAt?: string | null;
  updatedAt?: Date | null;
  repeat?: number | null;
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
    coverUrl: m.isAdult ? markAdultCover(m.coverImage?.large ?? null) : (m.coverImage?.large ?? null),
    bannerUrl: m.isAdult ? markAdultCover(m.bannerImage) : m.bannerImage,
    year: m.startDate?.year ?? null,
    description: cleanDescription(m.description),
    externalUrl: m.siteUrl,
    totalAmount,
    totalUnit,
    metadata: {
      format: m.format,
      romaji: m.title.romaji,
      ...(mediaType === "anime" && m.duration ? { episodeMinutes: m.duration } : {}),
      ...(m.isAdult ? { adult: true, explicitCover: true } : {}),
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
        startedAt: parseAniListFuzzyDate(e.startedAt),
        finishedAt: parseAniListFuzzyDate(e.completedAt),
        updatedAt: e.updatedAt ? new Date(e.updatedAt * 1000) : null,
        repeat: typeof e.repeat === "number" && e.repeat > 0 ? Math.floor(e.repeat) : null,
      });
    }
  }
  return out;
}

/** Fetches a public AniList user's anime, manga, and light novel lists (capped at 1,000 items). */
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
  startedAt?: string | null;
  finishedAt?: string | null;
  repeat?: number | null;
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
    const repeat = Math.max(0, Math.floor(Number($(el).find("my_times_watched").first().text().trim()) || 0));
    out.push({
      malId,
      kind: "ANIME",
      title,
      status: mapMalStatus($(el).find("my_status").first().text()),
      progress,
      rating: score >= 1 && score <= 10 ? Math.round(score) : null,
      startedAt: parseMalDateString($(el).find("my_start_date").first().text()),
      finishedAt: parseMalDateString($(el).find("my_finish_date").first().text()),
      repeat: repeat > 0 ? repeat : null,
    });
  });

  $("manga").each((_, el) => {
    const malId = Number($(el).find("manga_mangadb_id").first().text().trim());
    const title = $(el).find("manga_title").first().text().trim();
    if (!Number.isInteger(malId) || malId <= 0 || !title) return;
    const progress = Math.max(0, Math.floor(Number($(el).find("my_read_chapters").first().text().trim()) || 0));
    const score = Number($(el).find("my_score").first().text().trim()) || 0;
    const repeat = Math.max(0, Math.floor(Number($(el).find("my_times_read").first().text().trim()) || 0));
    out.push({
      malId,
      kind: "MANGA",
      title,
      status: mapMalStatus($(el).find("my_status").first().text()),
      progress,
      rating: score >= 1 && score <= 10 ? Math.round(score) : null,
      startedAt: parseMalDateString($(el).find("my_start_date").first().text()),
      finishedAt: parseMalDateString($(el).find("my_finish_date").first().text()),
      repeat: repeat > 0 ? repeat : null,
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
      startedAt: e.startedAt ?? null,
      finishedAt: e.finishedAt ?? null,
      repeat: e.repeat ?? null,
    });
  }
  return { matched, unmatched };
}

// --- MAL public username JSON list ------------------------------------------------

interface MalJsonRow {
  status?: number;
  score?: number;
  anime_id?: number;
  anime_title?: string | number;
  num_watched_episodes?: number;
  manga_id?: number;
  manga_title?: string | number;
  num_read_chapters?: number;
  start_date_string?: string | null;
  finish_date_string?: string | null;
}

export function mapMalNumericStatus(code: number | undefined): EntryStatus {
  switch (code) {
    case 1:
      return "active";
    case 2:
      return "finished";
    case 3:
      return "paused";
    case 4:
      return "dropped";
    default:
      return "planning";
  }
}

async function fetchMalJsonSlice(username: string, kind: "animelist" | "mangalist"): Promise<MalJsonRow[]> {
  const all: MalJsonRow[] = [];
  for (const offset of [0, 300, 600]) {
    const url = `https://myanimelist.net/${kind}/${encodeURIComponent(username)}/load.json?offset=${offset}&status=7`;
    try {
      const rows = await safeFetchJson<unknown>(url, { allowedHosts: ["myanimelist.net"], maxBytes: 4 * 1024 * 1024 });
      if (!Array.isArray(rows) || rows.length === 0) break;
      all.push(...(rows as MalJsonRow[]));
      if (rows.length < 300) break;
    } catch (err) {
      if (err instanceof ImportError && (err.code === "not_found" || err.detail === 400 || err.detail === 403)) {
        break;
      }
      if (offset === 0) throw err;
      break;
    }
  }
  return all;
}

/** Fetches a public MyAnimeList user's anime & manga lists via load.json and resolves via AniList. */
export async function fetchMalUserList(
  username: string,
  includePlanning = true,
): Promise<{ matched: ImportedListEntry[]; unmatched: number }> {
  const clean = username.trim().replace(/^@/, "");
  if (!/^[A-Za-z0-9_-]{2,32}$/.test(clean)) {
    throw new Error("Enter a valid MyAnimeList username (2-32 letters, numbers, _ or -).");
  }
  const [animeRows, mangaRows] = await Promise.all([
    fetchMalJsonSlice(clean, "animelist"),
    fetchMalJsonSlice(clean, "mangalist"),
  ]);

  const parsed: MalParsedEntry[] = [];
  for (const r of animeRows) {
    if (!r.anime_id || !Number.isInteger(r.anime_id)) continue;
    const score = typeof r.score === "number" ? r.score : 0;
    parsed.push({
      malId: r.anime_id,
      kind: "ANIME",
      title: String(r.anime_title ?? `MAL #${r.anime_id}`),
      status: mapMalNumericStatus(r.status),
      progress: Math.max(0, Math.floor(r.num_watched_episodes ?? 0)),
      rating: score >= 1 && score <= 10 ? Math.round(score) : null,
      startedAt: parseMalDateString(r.start_date_string),
      finishedAt: parseMalDateString(r.finish_date_string),
    });
  }
  for (const r of mangaRows) {
    if (!r.manga_id || !Number.isInteger(r.manga_id)) continue;
    const score = typeof r.score === "number" ? r.score : 0;
    parsed.push({
      malId: r.manga_id,
      kind: "MANGA",
      title: String(r.manga_title ?? `MAL Manga #${r.manga_id}`),
      status: mapMalNumericStatus(r.status),
      progress: Math.max(0, Math.floor(r.num_read_chapters ?? 0)),
      rating: score >= 1 && score <= 10 ? Math.round(score) : null,
      startedAt: parseMalDateString(r.start_date_string),
      finishedAt: parseMalDateString(r.finish_date_string),
    });
  }
  if (parsed.length === 0) return { matched: [], unmatched: 0 };
  return resolveMalList(parsed, includePlanning);
}

// --- VNDB user list (Kana API) ----------------------------------------------------

const VNDB_API_BASE = "https://api.vndb.org/kana";
const VNDB_ULIST_FIELDS =
  "id,vote,started,finished,lastmod,labels.id,labels.label,vn.id,vn.title,vn.alttitle,vn.image.url,vn.image.sexual,vn.image.violence,vn.released,vn.length_minutes,vn.description,vn.rating,vn.developers.name";

interface VndbUlistItem {
  id: string;
  vote: number | null;
  started?: string | null;
  finished?: string | null;
  lastmod?: number | null;
  labels?: { id: number; label: string }[];
  vn?: {
    id: string;
    title: string;
    alttitle: string | null;
    image: { url: string; sexual: number; violence: number } | null;
    released: string | null;
    length_minutes: number | null;
    description: string | null;
    rating?: number | null;
    developers?: { name: string | null }[];
  } | null;
}

export function mapVndbLabelsToStatus(labels: { id: number; label: string }[] | undefined): EntryStatus {
  const ids = new Set((labels ?? []).map((l) => l.id));
  if (ids.has(1)) return "active";
  if (ids.has(2)) return "finished";
  if (ids.has(3)) return "paused";
  if (ids.has(4)) return "dropped";
  if (ids.has(5)) return "planning";
  const names = (labels ?? []).map((l) => l.label.toLowerCase());
  if (names.some((n) => n.includes("playing"))) return "active";
  if (names.some((n) => n.includes("finished"))) return "finished";
  if (names.some((n) => n.includes("stalled"))) return "paused";
  if (names.some((n) => n.includes("dropped"))) return "dropped";
  return "planning";
}

export function normalizeVndbVote(vote: number | null | undefined): number | null {
  if (!vote || vote <= 0) return null;
  return Math.max(1, Math.min(10, Math.round(vote / 10)));
}

async function resolveVndbUserId(usernameOrId: string): Promise<string | null> {
  const clean = usernameOrId.trim().replace(/^@/, "");
  if (/^u\d{1,9}$/i.test(clean)) return clean.toLowerCase();
  const data = await safeFetchJson<Record<string, { id?: string } | null>>(
    `${VNDB_API_BASE}/user?q=${encodeURIComponent(clean)}`,
    { allowedHosts: ["api.vndb.org"] },
  );
  const entry = Object.values(data).find((v) => v && typeof v.id === "string");
  return entry?.id ?? null;
}

/** Fetches a public VNDB user's visual novel list (up to 1,000 items). */
export async function fetchVndbUserList(usernameOrId: string, includePlanning = true): Promise<ImportedListEntry[]> {
  const clean = usernameOrId.trim();
  if (!clean || clean.length > 64) throw new Error("Enter a VNDB username or u12345 user ID.");
  const userId = await resolveVndbUserId(clean);
  if (!userId) return [];

  const entries: ImportedListEntry[] = [];
  for (let page = 1; page <= 10; page++) {
    const res = await fetch(`${VNDB_API_BASE}/ulist`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        user: userId,
        fields: VNDB_ULIST_FIELDS,
        results: 100,
        page,
        sort: "vote",
        reverse: true,
      }),
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (res.status === 404) break;
    if (!res.ok) throw new Error(`VNDB responded ${res.status}`);
    const json = (await res.json()) as { results?: VndbUlistItem[]; more?: boolean };
    for (const row of json.results ?? []) {
      const vn = row.vn;
      if (!vn) continue;
      const status = mapVndbLabelsToStatus(row.labels);
      if (!includePlanning && status === "planning") continue;

      const explicitCover = Boolean(vn.image && (vn.image.sexual >= 1 || vn.image.violence >= 1));
      const coverUrl = vn.image ? (markCover(vn.image.url, { adult: true, explicit: explicitCover })) : null;
      const devs = (vn.developers ?? []).map((d) => d.name?.trim()).filter((n): n is string => Boolean(n));
      const details: Record<string, string> = {};
      if (devs.length) details.Developer = devs.slice(0, 3).join(", ");
      if (typeof vn.rating === "number" && vn.rating > 0) details["VNDB rating"] = `${(vn.rating / 10).toFixed(2)}/10`;
      if (typeof vn.length_minutes === "number" && vn.length_minutes > 0) {
        const hrs = Math.round((vn.length_minutes / 60) * 10) / 10;
        details["Est. length"] = hrs >= 1 ? `${hrs} h` : `${vn.length_minutes} min`;
      }
      const yearMatch = /^(\d{4})/.exec(vn.released ?? "");

      entries.push({
        item: {
          source: "vndb",
          sourceId: vn.id,
          mediaType: "visual_novel",
          title: vn.title,
          titleNative: vn.alttitle,
          coverUrl,
          bannerUrl: null,
          year: yearMatch ? Number(yearMatch[1]) : null,
          description: cleanDescription(vn.description),
          externalUrl: `https://vndb.org/${vn.id}`,
          totalAmount: null,
          totalUnit: null,
          metadata: {
            lengthMinutes: vn.length_minutes,
            // The list endpoint doesn't say whether a VN is 18+. withVnRecords() fills that in;
            // where it can't, the title stays out of public pages until the next sync:vndb.
            adult: true,
            explicitCover,
            ...(Object.keys(details).length ? { details } : {}),
          },
        },
        status,
        progress: 0,
        rating: normalizeVndbVote(row.vote),
        startedAt: parseIsoDateString(row.started),
        finishedAt: parseIsoDateString(row.finished),
        updatedAt: row.lastmod ? new Date(row.lastmod * 1000) : null,
      });
    }
    if (!json.more || entries.length >= MAX_IMPORT_ITEMS) break;
  }

  return withVnRecords(entries.sort((a, b) => STATUS_PRIORITY[a.status] - STATUS_PRIORITY[b.status]).slice(0, MAX_IMPORT_ITEMS));
}

/** Swap the list's thin rows for full ones: from the local mirror, then VNDB for the rest. */
async function withVnRecords(entries: ImportedListEntry[]): Promise<ImportedListEntry[]> {
  const records = new Map<string, VnRecord>();
  try {
    for (const [id, vn] of await getVnRecords(entries.map((e) => e.item.sourceId))) records.set(id, vn);
    const missing = entries.map((e) => e.item.sourceId).filter((id) => !records.has(id));
    for (let i = 0; i < missing.length; i += 50) {
      const batch = await fetchVnRecords(missing.slice(i, i + 50));
      rememberVns(batch);
      for (const vn of batch) records.set(vn.vndbId, vn);
    }
  } catch (err) {
    console.warn("[import] VNDB details unavailable:", err instanceof Error ? err.message : err);
  }
  return entries.map((e) => {
    const vn = records.get(e.item.sourceId);
    return vn ? { ...e, item: { ...e.item, ...vnToResult(vn) } } : e;
  });
}

// --- LearnNatively public reading list ---------------------------------------------

const LEARN_NATIVELY_COVER_HOSTS = new Set(["d1b14unh5d6w7g.cloudfront.net", "images-na.ssl-images-amazon.com", "learnnatively.com"]);

function inferNativelyType(typeLabel: string): MediaType {
  const s = typeLabel.toLowerCase();
  if (s.includes("manga")) return "manga";
  if (s.includes("light novel")) return "light_novel";
  if (s.includes("graded reader")) return "graded_reader";
  return "book";
}

/** Pure HTML parser for LearnNatively user shelf pages (`/user/<name>/jpn/books/`). */
export function parseLearnNativelyHtml(html: string, defaultStatus: EntryStatus): ImportedListEntry[] {
  const $ = load(html);
  const out: ImportedListEntry[] = [];
  const seen = new Set<string>();

  $("a[href*='/book/']").each((_, linkEl) => {
    const href = $(linkEl).attr("href") ?? "";
    const idMatch = /\/book\/([a-z0-9-]+)\/?/i.exec(href);
    if (!idMatch) return;
    const bookId = idMatch[1];
    if (seen.has(bookId)) return;

    const card = $(linkEl).closest("li, article, .book-card, .book-item, .library-item, .card, div[class*='book']");
    const scope = card.length ? card : $(linkEl).parent();

    const title =
      scope.find("h3, h4, .book-title, .title, [data-book-title]").first().text().replace(/\s+/g, " ").trim() ||
      $(linkEl).text().replace(/\s+/g, " ").trim();
    if (!title || title.length < 2) return;
    seen.add(bookId);

    const typeText = scope.find(".book-type, .media-type, .badge, .tag").text();
    const mediaType = inferNativelyType(typeText);

    const levelMatch = /\bL(\d{1,2})\b/i.exec(scope.text());
    const ratingAttr = scope.attr("data-rating") ?? scope.find("[data-rating]").attr("data-rating");
    const rawRating = ratingAttr ? Number(ratingAttr) : null;
    const rating =
      rawRating && Number.isFinite(rawRating) && rawRating > 0
        ? Math.max(1, Math.min(10, Math.round(rawRating <= 5 ? rawRating * 2 : rawRating)))
        : null;

    const rawCover = scope.find("img").first().attr("src") ?? null;
    let coverUrl = absUrl(rawCover, "https://learnnatively.com/");
    if (coverUrl && !LEARN_NATIVELY_COVER_HOSTS.has(new URL(coverUrl).hostname)) coverUrl = null;

    const details: Record<string, string> = {};
    if (levelMatch) details["Natively level"] = `Level ${levelMatch[1]}`;
    const pages = firstInt(scope.find(".page-count, .pages").text());
    if (pages) details["Page count"] = String(pages);

    out.push({
      item: {
        source: "learnnatively",
        sourceId: bookId,
        mediaType,
        title,
        titleNative: title,
        coverUrl,
        bannerUrl: null,
        year: null,
        description: null,
        externalUrl: `https://learnnatively.com/book/${bookId}/`,
        totalAmount: pages,
        totalUnit: pages ? "pages" : null,
        metadata: {
          language: "ja",
          ...(Object.keys(details).length ? { details } : {}),
        },
      },
      status: defaultStatus,
      progress: 0,
      rating,
    });
  });

  return out;
}

/** Fetches a public LearnNatively Japanese library for a username. */
export async function fetchLearnNativelyList(username: string, includePlanning = true): Promise<ImportedListEntry[]> {
  const clean = username.trim().replace(/^@/, "");
  if (!/^[A-Za-z0-9_.-]{1,40}$/.test(clean)) {
    throw new Error("Enter a valid LearnNatively username.");
  }

  const statuses: [string, EntryStatus][] = [
    ["reading", "active"],
    ["finished", "finished"],
    ["stopped", "dropped"],
    ...(includePlanning ? ([["wish_list", "planning"]] as [string, EntryStatus][]) : []),
  ];

  const byId = new Map<string, ImportedListEntry>();
  for (const [param, status] of statuses) {
    const url = `https://learnnatively.com/user/${encodeURIComponent(clean)}/jpn/books/?status=${param}`;
    try {
      const { text: html } = await safeFetchText(url, { allowedHosts: ["learnnatively.com"] });
      for (const entry of parseLearnNativelyHtml(html, status)) {
        const prev = byId.get(entry.item.sourceId);
        if (!prev || STATUS_PRIORITY[entry.status] < STATUS_PRIORITY[prev.status]) {
          byId.set(entry.item.sourceId, entry);
        }
      }
    } catch (err) {
      if (err instanceof ImportError && err.code === "not_found") continue;
      throw err;
    }
  }

  return [...byId.values()]
    .sort((a, b) => STATUS_PRIORITY[a.status] - STATUS_PRIORITY[b.status])
    .slice(0, MAX_IMPORT_ITEMS);
}

// --- Bookmeter (読書メーター) public shelf ----------------------------------------

const BOOKMETER_COVER_HOSTS = new Set(["m.media-amazon.com", "img.bookmeter.com"]);

/** Extracts numeric user ID from "123456" or "https://bookmeter.com/users/123456". */
export function extractBookmeterUserId(raw: string): string | null {
  const trimmed = raw.trim();
  if (/^\d{1,12}$/.test(trimmed)) return trimmed;
  try {
    const u = new URL(trimmed);
    if (u.hostname.toLowerCase() !== "bookmeter.com") return null;
    const m = /^\/users\/(\d{1,12})(?:\/|$)/.exec(u.pathname);
    return m ? m[1] : null;
  } catch {
    return null;
  }
}

/** Pure HTML parser for Bookmeter user shelf pages (`/users/<id>/books/reading`, `read`, `wish`). */
export function parseBookmeterShelfHtml(html: string, status: EntryStatus): ImportedListEntry[] {
  const $ = load(html);
  const out: ImportedListEntry[] = [];
  const seen = new Set<string>();

  $("a[href^='/books/'], a[href^='https://bookmeter.com/books/']").each((_, linkEl) => {
    const href = $(linkEl).attr("href") ?? "";
    const m = /\/books\/(\d{1,12})(?:\/|$)/.exec(href);
    if (!m) return;
    const bookId = m[1];
    if (seen.has(bookId)) return;

    const card = $(linkEl).closest("li.group__book, li.book-list__item, .book-list__book, li, article");
    const scope = card.length ? card : $(linkEl).parent();

    const title =
      scope.find(".detail__title a, .book__title a, .title a").first().text().replace(/\s+/g, " ").trim() ||
      $(linkEl).attr("title")?.trim() ||
      $(linkEl).text().replace(/\s+/g, " ").trim();
    if (!title || title.length < 1) return;
    seen.add(bookId);

    const author = scope.find(".detail__authors a, .detail__author, .book__author").first().text().replace(/\s+/g, " ").trim() || null;
    const pages = firstInt(scope.find(".detail__page, .page").first().text());
    const rawCover = scope.find("img").first().attr("src") ?? null;
    let coverUrl = absUrl(rawCover, "https://bookmeter.com/");
    if (coverUrl && !BOOKMETER_COVER_HOSTS.has(new URL(coverUrl).hostname)) coverUrl = null;

    const details: Record<string, string> = {};
    if (author) details.Author = author;
    if (pages) details["Page count"] = String(pages);

    out.push({
      item: {
        source: "bookmeter",
        sourceId: bookId,
        mediaType: "book",
        title,
        titleNative: title,
        coverUrl,
        bannerUrl: null,
        year: null,
        description: null,
        externalUrl: `https://bookmeter.com/books/${bookId}`,
        totalAmount: pages,
        totalUnit: pages ? "pages" : null,
        metadata: {
          language: "ja",
          ...(Object.keys(details).length ? { details } : {}),
        },
      },
      status,
      progress: 0,
      rating: null,
    });
  });

  return out;
}

/** Fetches a public Bookmeter user's reading, read, and optional wish shelves. */
export async function fetchBookmeterUserList(userIdOrUrl: string, includePlanning = true): Promise<ImportedListEntry[]> {
  const userId = extractBookmeterUserId(userIdOrUrl);
  if (!userId) {
    throw new Error("Enter a numeric Bookmeter user ID or profile URL (https://bookmeter.com/users/123456).");
  }

  const shelves: [string, EntryStatus][] = [
    ["reading", "active"],
    ["read", "finished"],
    ...(includePlanning ? ([["wish", "planning"]] as [string, EntryStatus][]) : []),
  ];

  const byId = new Map<string, ImportedListEntry>();
  for (const [shelf, status] of shelves) {
    const url = `https://bookmeter.com/users/${userId}/books/${shelf}`;
    try {
      const { text: html } = await safeFetchText(url, { allowedHosts: IMPORT_HOSTS.bookmeter });
      for (const entry of parseBookmeterShelfHtml(html, status)) {
        const prev = byId.get(entry.item.sourceId);
        if (!prev || STATUS_PRIORITY[entry.status] < STATUS_PRIORITY[prev.status]) {
          byId.set(entry.item.sourceId, entry);
        }
      }
    } catch (err) {
      if (err instanceof ImportError && err.code === "not_found") continue;
      throw err;
    }
  }

  return [...byId.values()]
    .sort((a, b) => STATUS_PRIORITY[a.status] - STATUS_PRIORITY[b.status])
    .slice(0, MAX_IMPORT_ITEMS);
}
