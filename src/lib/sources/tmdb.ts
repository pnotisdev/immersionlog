import type { MediaType } from "@/db/schema";
import { cleanDescription, FETCH_TIMEOUT_MS, type SearchResponse, type SearchResult, yearFrom } from "./types";

const API = "https://api.themoviedb.org/3";
const IMG = "https://image.tmdb.org/t/p/w342";
const BACKDROP = "https://image.tmdb.org/t/p/w1280";

interface TmdbMovie {
  runtime?: number | null;
  id: number;
  title: string;
  original_title: string;
  original_language: string;
  poster_path: string | null;
  backdrop_path: string | null;
  release_date: string | null;
  overview: string | null;
}
interface TmdbTv {
  id: number;
  name: string;
  original_name: string;
  original_language: string;
  poster_path: string | null;
  backdrop_path: string | null;
  first_air_date: string | null;
  overview: string | null;
}

export type { TmdbMovie, TmdbTv };

/**
 * The one TMDB → row mapping. Shared with the IMDb importer (./imdb.ts), which resolves
 * IMDb ids through TMDB's /find endpoint: both paths must produce the same
 * (source, sourceId) so an IMDb link and a TMDB search for the same film are one row.
 */
export function tmdbToResult(r: TmdbMovie | TmdbTv, kind: "movie" | "series", mediaType: MediaType = kind): SearchResult {
  const isMovie = kind === "movie";
  const m = r as TmdbMovie;
  const t = r as TmdbTv;
  const title = isMovie ? m.title : t.name;
  const original = isMovie ? m.original_title : t.original_name;
  const date = isMovie ? m.release_date : t.first_air_date;
  return {
    source: "tmdb",
    sourceId: `${isMovie ? "movie" : "tv"}:${r.id}`,
    mediaType,
    title,
    // Only treat the original title as "native" when it's actually Japanese.
    titleNative: r.original_language === "ja" && original !== title ? original : null,
    coverUrl: r.poster_path ? `${IMG}${r.poster_path}` : null,
    bannerUrl: r.backdrop_path ? `${BACKDROP}${r.backdrop_path}` : null,
    year: yearFrom(date),
    description: cleanDescription(r.overview),
    externalUrl: `https://www.themoviedb.org/${isMovie ? "movie" : "tv"}/${r.id}`,
    totalAmount: null,
    totalUnit: null,
    metadata: { originalLanguage: r.original_language, ...(isMovie && m.runtime && m.runtime > 0 ? {lengthMinutes:m.runtime} : {}) },
  };
}

/** One title by our sourceId ("movie:603" / "tv:1396"), or null. */
export async function getTmdb(sourceId: string): Promise<SearchResult | null> {
  const key = process.env.TMDB_API_KEY;
  const m = /^(movie|tv):(\d{1,9})$/.exec(sourceId);
  if (!key || !m) return null;
  const url = new URL(`${API}/${m[1]}/${m[2]}`);
  url.searchParams.set("api_key", key);
  const res = await fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`TMDB responded ${res.status}`);
  return tmdbToResult((await res.json()) as TmdbMovie | TmdbTv, m[1] === "movie" ? "movie" : "series");
}

export async function searchTmdb(kind: "movie" | "series", q: string): Promise<SearchResponse> {
  const key = process.env.TMDB_API_KEY;
  if (!key) {
    return { results: [], warning: "TMDB search is not configured (set TMDB_API_KEY). You can still add movies/series manually." };
  }
  const path = kind === "movie" ? "search/movie" : "search/tv";
  const url = new URL(`${API}/${path}`);
  url.searchParams.set("query", q);
  url.searchParams.set("include_adult", "false");
  url.searchParams.set("api_key", key);

  const res = await fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  if (!res.ok) throw new Error(`TMDB responded ${res.status}`);
  const json = (await res.json()) as { results: (TmdbMovie | TmdbTv)[] };

  const results: SearchResult[] = json.results.slice(0, 12).map((r) => tmdbToResult(r, kind));
  return { results };
}

export async function tmdbSeason(id: string, season: number) {
  const key = process.env.TMDB_API_KEY;
  if (!key || !/^tv:\d{1,9}$/.test(id) || !Number.isInteger(season) || season < 0 || season > 999) return [];
  const url = new URL(`${API}/tv/${id.slice(3)}/season/${season}`);
  url.searchParams.set("api_key", key);
  const res = await fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  if (!res.ok) return [];
  const data = (await res.json()) as { episodes?: { episode_number: number; runtime: number | null; name: string }[] };
  return (data.episodes ?? []).flatMap((ep) =>
    ep.runtime && ep.runtime > 0 && ep.runtime <= 1440
      ? [{ title: `S${season} E${ep.episode_number} · ${ep.name}`.slice(0, 200), seconds: ep.runtime * 60 }]
      : [],
  );
}
