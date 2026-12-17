/*
 * MyAnimeList metadata via Jikan API v4 (free, no key required).
 * Includes an AniList GraphQL idMal fallback when api.jikan.moe times out or rate-limits.
 */
import "server-only";
import type { MediaType } from "@/db/schema";
import { IMPORT_HOSTS } from "./hosts";
import { safeFetchJson } from "./http";
import {
  cleanDescription,
  FETCH_TIMEOUT_MS,
  ImportError,
  type ImportResult,
  type ParsedImportUrl,
  type SearchResponse,
  type SearchResult,
  type UrlImporter,
  yearFrom,
} from "./types";

const API_HOST = "api.jikan.moe";
const ANILIST_ENDPOINT = "https://graphql.anilist.co";
const COVER_HOSTS = ["cdn.myanimelist.net", "s4.anilist.co"];
const MAL_PATH_RE = /^\/(anime|manga)\/(\d+)(?:\/|$)/;
const SOURCE_ID_RE = /^(anime|manga):(\d+)$/;

/** After Jikan fails to answer, searches skip it for this long instead of each waiting out a timeout. */
const DOWN_FOR_MS = 5 * 60_000;
let downUntil = 0;

/** Thrown, without a request, while Jikan is being skipped. */
export const JIKAN_SKIPPED = "jikan_skipped";

/** Unreachable, timed out or a server error: Jikan or MyAnimeList itself is down. Also true while skipping. */
export function isJikanOutage(err: unknown): boolean {
  if (!(err instanceof ImportError)) return false;
  if (err.code === "timeout") return true;
  return err.code === "upstream_status" && (typeof err.detail === "string" || (typeof err.detail === "number" && err.detail >= 500));
}

async function jikanJson<T>(url: URL): Promise<T> {
  if (Date.now() < downUntil) throw new ImportError("upstream_status", JIKAN_SKIPPED);
  try {
    return await safeFetchJson<T>(url, { allowedHosts: [API_HOST] });
  } catch (err) {
    if (isJikanOutage(err) && Date.now() >= downUntil) {
      downUntil = Date.now() + DOWN_FOR_MS;
      console.warn(`[jikan] not answering (${err instanceof ImportError ? err.detail : err}); skipping it for ${DOWN_FOR_MS / 60_000} minutes`);
    }
    throw err;
  }
}

/** For tests: forget an outage. */
export function _resetJikanOutage() {
  downUntil = 0;
}

function allowedCover(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    return COVER_HOSTS.includes(new URL(url).hostname) ? url : null;
  } catch {
    return null;
  }
}

/** Pure: parse MyAnimeList anime or manga URL into canonical form. */
export function parseMalUrl(url: URL): ParsedImportUrl | null {
  const m = MAL_PATH_RE.exec(url.pathname);
  if (!m) return null;
  const [, kind, id] = m;
  return {
    sourceId: `${kind}:${id}`,
    canonicalUrl: `https://myanimelist.net/${kind}/${id}`,
  };
}

/** Pure: parse strings like "24 min per ep", "1 hr 52 min", "23 min" into minutes. */
export function parseJikanDurationMinutes(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const hrMatch = /(\d+)\s*hr/i.exec(raw);
  const minMatch = /(\d+)\s*min/i.exec(raw);
  const total = Number(hrMatch?.[1] ?? 0) * 60 + Number(minMatch?.[1] ?? 0);
  return total > 0 ? total : null;
}

export interface JikanImages {
  jpg?: { large_image_url?: string | null; image_url?: string | null };
  webp?: { large_image_url?: string | null; image_url?: string | null };
}

export interface JikanAnime {
  mal_id: number;
  url?: string;
  title?: string;
  title_english?: string | null;
  title_japanese?: string | null;
  type?: string | null;
  episodes?: number | null;
  duration?: string | null;
  score?: number | null;
  synopsis?: string | null;
  year?: number | null;
  aired?: { from?: string | null };
  studios?: { name?: string }[];
  images?: JikanImages;
}

export interface JikanManga {
  mal_id: number;
  url?: string;
  title?: string;
  title_english?: string | null;
  title_japanese?: string | null;
  type?: string | null;
  chapters?: number | null;
  volumes?: number | null;
  score?: number | null;
  synopsis?: string | null;
  published?: { from?: string | null };
  authors?: { name?: string }[];
  images?: JikanImages;
}

function pickCover(images: JikanImages | undefined): string | null {
  return allowedCover(
    images?.webp?.large_image_url ??
      images?.jpg?.large_image_url ??
      images?.webp?.image_url ??
      images?.jpg?.image_url,
  );
}

export function fromJikanAnime(a: JikanAnime): SearchResult {
  const title = (a.title_english ?? a.title ?? a.title_japanese)?.trim();
  if (!title) throw new ImportError("no_title", a.mal_id);
  const epMinutes = parseJikanDurationMinutes(a.duration);
  const studio = a.studios?.map((s) => s.name).filter(Boolean).join(", ");
  const canonical = `https://myanimelist.net/anime/${a.mal_id}`;
  const details: Record<string, string> = {};
  if (a.type) details.Type = a.type;
  if (a.episodes) details.Episodes = String(a.episodes);
  if (epMinutes) details.Runtime = `${epMinutes} min/ep`;
  if (a.score) details.Score = `${a.score.toFixed(1)}/10`;
  if (studio) details.Studio = studio;

  return {
    source: "jikan",
    sourceId: `anime:${a.mal_id}`,
    mediaType: "anime",
    title,
    titleNative: a.title_japanese?.trim() || null,
    coverUrl: pickCover(a.images),
    bannerUrl: null,
    year: a.year ?? yearFrom(a.aired?.from),
    description: cleanDescription(a.synopsis),
    externalUrl: a.url || canonical,
    totalAmount: a.episodes && a.episodes > 0 ? a.episodes : null,
    totalUnit: a.episodes && a.episodes > 0 ? "episodes" : null,
    metadata: {
      malId: a.mal_id,
      ...(epMinutes ? { episodeMinutes: epMinutes } : {}),
      ...(a.score ? { score: a.score } : {}),
      ...(a.title ? { romaji: a.title } : {}),
      details,
      links: { jikan: canonical },
    },
  };
}

export function fromJikanManga(m: JikanManga, hintType?: MediaType): SearchResult {
  const title = (m.title_english ?? m.title ?? m.title_japanese)?.trim();
  if (!title) throw new ImportError("no_title", m.mal_id);
  const kind = m.type?.toLowerCase() ?? "";
  const isNovel = kind.includes("novel") || hintType === "light_novel";
  const mediaType: MediaType = isNovel ? "light_novel" : "manga";
  const canonical = `https://myanimelist.net/manga/${m.mal_id}`;

  let totalAmount: number | null = null;
  let totalUnit: SearchResult["totalUnit"] = null;
  if (mediaType === "light_novel" && m.volumes) {
    totalAmount = m.volumes;
    totalUnit = "volumes";
  } else if (m.chapters) {
    totalAmount = m.chapters;
    totalUnit = "chapters";
  } else if (m.volumes) {
    totalAmount = m.volumes;
    totalUnit = "volumes";
  }

  const authors = m.authors?.map((a) => a.name).filter((n): n is string => Boolean(n)) ?? [];
  const details: Record<string, string> = {};
  if (m.type) details.Type = m.type;
  if (m.volumes) details.Volumes = String(m.volumes);
  if (m.chapters) details.Chapters = String(m.chapters);
  if (m.score) details.Score = `${m.score.toFixed(1)}/10`;

  return {
    source: "jikan",
    sourceId: `manga:${m.mal_id}`,
    mediaType,
    title,
    titleNative: m.title_japanese?.trim() || null,
    coverUrl: pickCover(m.images),
    bannerUrl: null,
    year: yearFrom(m.published?.from),
    description: cleanDescription(m.synopsis),
    externalUrl: m.url || canonical,
    totalAmount,
    totalUnit,
    metadata: {
      malId: m.mal_id,
      ...(authors.length ? { authors } : {}),
      ...(m.score ? { score: m.score } : {}),
      ...(m.title ? { romaji: m.title } : {}),
      details,
      links: { jikan: canonical },
    },
  };
}

const BY_MAL_ID_QUERY = /* GraphQL */ `
  query ByMalId($idMal: Int, $type: MediaType) {
    Media(idMal: $idMal, type: $type) {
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
    }
  }
`;

interface AniListMalFallback {
  id: number;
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

async function fetchViaAniListMalFallback(kind: "anime" | "manga", malId: number, canonicalUrl: string, hintType?: MediaType): Promise<ImportResult> {
  const res = await fetch(ANILIST_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ query: BY_MAL_ID_QUERY, variables: { idMal: malId, type: kind.toUpperCase() } }),
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!res.ok) throw new ImportError("upstream_status", res.status);
  const json = (await res.json()) as { data?: { Media?: AniListMalFallback | null } };
  const m = json.data?.Media;
  if (!m) throw new ImportError("not_found", `${kind}:${malId}`);

  const mediaType: MediaType = kind === "anime" ? "anime" : m.format === "NOVEL" || hintType === "light_novel" ? "light_novel" : "manga";
  const title = m.title.english ?? m.title.romaji ?? m.title.native ?? `MyAnimeList #${malId}`;
  let totalAmount: number | null = null;
  let totalUnit: SearchResult["totalUnit"] = null;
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
    result: {
      source: "jikan",
      sourceId: `${kind}:${malId}`,
      mediaType,
      title,
      titleNative: m.title.native,
      coverUrl: allowedCover(m.coverImage?.large),
      bannerUrl: allowedCover(m.bannerImage),
      year: m.startDate?.year ?? null,
      description: cleanDescription(m.description),
      externalUrl: canonicalUrl,
      totalAmount,
      totalUnit,
      metadata: {
        malId,
        ...(m.isAdult ? { adult: true } : {}),
        ...(m.duration && mediaType === "anime" ? { episodeMinutes: m.duration } : {}),
        ...(m.title.romaji ? { romaji: m.title.romaji } : {}),
        links: {
          jikan: canonicalUrl,
          ...(m.siteUrl ? { anilist: m.siteUrl } : {}),
        },
      },
    },
    warnings: ["Jikan was unreachable; loaded matching MyAnimeList metadata via AniList."],
  };
}

export async function searchJikan(mediaType: "anime" | "manga" | "light_novel", q: string): Promise<SearchResponse> {
  const isAnime = mediaType === "anime";
  const url = new URL(`https://${API_HOST}/v4/${isAnime ? "anime" : "manga"}`);
  url.searchParams.set("q", q);
  url.searchParams.set("sfw", "true");
  url.searchParams.set("limit", "10");
  if (mediaType === "light_novel") url.searchParams.set("type", "lightnovel");

  const json = await jikanJson<{ data?: (JikanAnime | JikanManga)[] }>(url);
  const results: SearchResult[] = [];
  for (const item of json.data ?? []) {
    try {
      results.push(isAnime ? fromJikanAnime(item as JikanAnime) : fromJikanManga(item as JikanManga, mediaType));
    } catch {
      /* skip malformed hit */
    }
  }
  return { results };
}

export async function getJikan(sourceId: string, hintType?: MediaType): Promise<SearchResult | null> {
  const m = SOURCE_ID_RE.exec(sourceId.trim());
  if (!m) return null;
  const [, kind, id] = m;
  try {
    return (await jikanImporter.fetch({ sourceId: `${kind}:${id}`, canonicalUrl: `https://myanimelist.net/${kind}/${id}` }, { hintType })).result;
  } catch (err) {
    if (err instanceof ImportError && err.code === "not_found") return null;
    throw err;
  }
}

export const jikanImporter: UrlImporter = {
  source: "jikan",
  hosts: IMPORT_HOSTS.jikan,
  fetchHosts: [API_HOST],
  mediaTypes: ["anime", "manga", "light_novel"],
  parse: parseMalUrl,
  async fetch(parsed, options): Promise<ImportResult> {
    const m = SOURCE_ID_RE.exec(parsed.sourceId);
    if (!m) throw new ImportError("invalid_url", parsed.sourceId);
    const kind = m[1] as "anime" | "manga";
    const id = Number(m[2]);
    const url = new URL(`https://${API_HOST}/v4/${kind}/${id}`);

    try {
      const json = await jikanJson<{ data?: JikanAnime | JikanManga }>(url);
      if (!json.data) throw new ImportError("not_found", parsed.sourceId);
      const result = kind === "anime" ? fromJikanAnime(json.data as JikanAnime) : fromJikanManga(json.data as JikanManga, options.hintType);
      return { result, warnings: [] };
    } catch (err) {
      if (err instanceof ImportError && err.code === "not_found") throw err;
      if (!(err instanceof ImportError && err.detail === JIKAN_SKIPPED)) {
        console.warn("[import] jikan failed, trying AniList idMal fallback:", err instanceof ImportError ? `${err.code} (${err.detail})` : err);
      }
      return fetchViaAniListMalFallback(kind, id, parsed.canonicalUrl, options.hintType);
    }
  },
};
