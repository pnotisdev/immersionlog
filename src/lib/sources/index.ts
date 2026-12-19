import type { MediaType } from "@/db/schema";
import { markCover } from "@/lib/adult-cover";
import { cacheGet, cacheSet } from "@/lib/cache-store";
import { effectiveSearchSource, MEDIA_TYPE_META } from "@/lib/media";
import { anilistImporter, searchAniList } from "./anilist";
import { aozoraImporter } from "./aozora";
import { backloggdImporter } from "./backloggd";
import { bookmeterImporter } from "./bookmeter";
import { bookwalkerImporter } from "./bookwalker";
import { boothImporter } from "./booth";
import { cmoaImporter } from "./cmoa";
import { dlsiteImporter } from "./dlsite";
import { dmmImporter } from "./dmm";
import { erogamescapeImporter } from "./erogamescape";
import { screenBook, searchBooks } from "./books";
import { getGoogleBook } from "./google-books";
import { getNdlBook, hasJapanese } from "./ndl";
import { imdbImporter } from "./imdb";
import { getJikan, isJikanOutage, jikanImporter, searchJikan } from "./jikan";
import { deckToResult, getJitenDeck, jitenImporter, searchJiten } from "./jiten";
import { kakuyomuImporter } from "./kakuyomu";
import { mangadexImporter } from "./mangadex";
import { melonbooksImporter } from "./melonbooks";
import { pixivImporter } from "./pixiv";
import { podcastRssImporter } from "./podcast-rss";
import { shonenJumpPlusImporter } from "./shonenjumpplus";
import { spotifyImporter } from "./spotify";
import { getSyosetu, searchSyosetu, syosetuImporter } from "./syosetu";
import { getTmdb, searchTmdb } from "./tmdb";
import { toranoanaImporter } from "./toranoana";
import {
  type ImportMetadata,
  type ImportOptions,
  type ImportResult,
  ImportError,
  type ParsedImportUrl,
  type SearchResponse,
  type SearchResult,
  type UrlImporter,
} from "./types";
import { getVnRecords, vndbIdOf } from "@/lib/vndb-catalog";
import { getVndb, searchVndb, vndbImporter } from "./vndb";
import { getYouTube, searchYouTube, youtubeImporter } from "./youtube";

export type { SearchResult, SearchResponse, ImportResult } from "./types";
export { ImportError } from "./types";

/** Route a search to the right external source for the media type. */
export async function searchExternal(mediaType: MediaType, q: string, opts: { allowAdult?: boolean } = {}): Promise<SearchResponse> {
  const res = await searchSource(mediaType, q, opts);
  // Sources mark what they know; this is the one place that enforces it for all of them.
  return opts.allowAdult ? res : { ...res, results: res.results.filter((r) => r.metadata?.adult !== true) };
}

async function searchSource(mediaType: MediaType, q: string, opts: { allowAdult?: boolean }): Promise<SearchResponse> {
  const query = q.trim();
  if (query.length < 2) return { results: [] };

  switch (effectiveSearchSource(mediaType)) {
    case "anilist":
      return searchAnimeMangaLn(mediaType as "anime" | "manga" | "light_novel", query, opts);
    case "vndb":
      return searchVndb(query, opts);
    case "tmdb":
      return searchTmdb(mediaType as "movie" | "series", query);
    case "google_books":
      return searchBooks(mediaType as "book" | "graded_reader", query);
    case "jiten":
      return searchJiten(mediaType, query);
    case "youtube": {
      if (process.env.YOUTUBE_API_KEY) {
        try {
          const yt = await searchYouTube(query);
          if (yt.results.length > 0) return yt;
        } catch (err) {
          console.warn("[search] youtube API failed, falling back to Jiten YouTube decks:", err);
        }
      }
      return searchJiten("youtube", query);
    }
    default:
      return { results: [], warning: `${MEDIA_TYPE_META[mediaType].label} has no search source; add it manually.` };
  }
}

/**
 * Primary search on AniList, falling back to Jikan v4 when AniList fails or returns
 * empty. For Japanese light-novel / web-novel queries, also merges Syosetu Narou hits.
 */
async function searchAnimeMangaLn(mediaType: "anime" | "manga" | "light_novel", q: string, opts: { allowAdult?: boolean }): Promise<SearchResponse> {
  const includeSyosetu = mediaType === "light_novel" && hasJapanese(q);
  const [anilistAttempt, syosetuAttempt] = await Promise.allSettled([
    searchAniList(mediaType, q, opts),
    includeSyosetu ? searchSyosetu(q, "light_novel") : Promise.resolve({ results: [] } satisfies SearchResponse),
  ]);

  let results: SearchResult[] = anilistAttempt.status === "fulfilled" ? anilistAttempt.value.results : [];
  if (results.length === 0) {
    try {
      results = (await searchJikan(mediaType, q)).results;
    } catch (err) {
      // An outage is logged once by jikan.ts, not on every search.
      if (!isJikanOutage(err)) console.error("[search] jikan fallback failed", err);
      if (anilistAttempt.status === "rejected") {
        // Both down: the local Jiten mirror still knows most anime and manga, with no network call.
        const local = await searchJiten(mediaType, q).catch(() => null);
        if (local?.results.length) results = local.results;
        // Nobody answered: say so, rather than pass an outage off as "nothing found".
        else if (!(includeSyosetu && syosetuAttempt.status === "fulfilled")) throw anilistAttempt.reason;
      }
    }
  }
  if (syosetuAttempt.status === "fulfilled" && syosetuAttempt.value.results.length > 0) {
    results = [...results, ...syosetuAttempt.value.results.slice(0, 6)];
  }
  return { results };
}

// --- Lookup by id ------------------------------------------------------------------

export type LookupSource = "anilist" | "vndb" | "tmdb" | "google_books" | "ndl" | "jiten" | "youtube" | "syosetu" | "jikan";

const LOOKUP_TTL_MS = 24 * 3600 * 1000;

/**
 * Re-read a search hit from its source by id, so what's stored in a shared row is what
 * the source says, never what a client sent. The picked media type is kept when that
 * type searches this source (book vs graded reader, game vs drama CD); AniList's own
 * anime/manga/LN split always wins. Cached for a day; misses (null) are not cached.
 */
export async function lookupExternal(source: LookupSource, sourceId: string, mediaType: MediaType): Promise<SearchResult | null> {
  const key = `lookup:v2:${source}:${sourceId}:${mediaType}`;
  const cached = await cacheGet<SearchResult>(key, LOOKUP_TTL_MS).catch(() => undefined);
  if (cached) return cached;

  // Book searches list Jiten decks too (./books.ts).
  const typeFits = effectiveSearchSource(mediaType) === source || (source === "jiten" && (mediaType === "book" || mediaType === "graded_reader"));
  let result: SearchResult | null = null;
  switch (source) {
    case "anilist": {
      if (!/^\d{1,9}$/.test(sourceId)) return null;
      try {
        result = (await anilistImporter.fetch({ sourceId, canonicalUrl: `https://anilist.co/anime/${sourceId}` }, {})).result;
      } catch (err) {
        if (err instanceof ImportError && err.code === "not_found") return null;
        throw err;
      }
      break;
    }
    case "vndb":
      result = await getVndb(sourceId);
      break;
    case "tmdb":
      result = await getTmdb(sourceId);
      if (result && typeFits) result = { ...result, mediaType };
      break;
    case "google_books":
      result = await getGoogleBook(sourceId, mediaType === "graded_reader" ? "graded_reader" : "book");
      break;
    case "ndl":
      result = await getNdlBook(sourceId, mediaType === "graded_reader" ? "graded_reader" : "book");
      break;
    case "jiten": {
      const deckId = Number(sourceId);
      if (!Number.isInteger(deckId) || deckId <= 0) return null;
      try {
        const { main, parent } = await getJitenDeck(deckId);
        result = deckToResult(main, parent, typeFits ? mediaType : undefined).result;
      } catch (err) {
        if (err instanceof ImportError && err.code === "not_found") return null;
        throw err;
      }
      break;
    }
    case "youtube":
      result = await getYouTube(sourceId, mediaType === "podcast" ? "podcast" : "youtube");
      break;
    case "syosetu":
      result = await getSyosetu(sourceId, mediaType === "book" ? "book" : "light_novel");
      break;
    case "jikan":
      result = await getJikan(sourceId, mediaType);
      break;
  }
  if (result && (source === "google_books" || source === "ndl")) result = screenBook(result);
  if (result) {
    result = finalize({ result: await withVnFlags(result), warnings: [] }).result;
    cacheSet(key, result).catch((err) => console.error("[lookup] failed to cache", key, err));
  }
  return result;
}

// --- Import from URL ----------------------------------------------------------------

/**
 * Every paste-a-link importer. JPDB is intentionally absent: its terms of use forbid
 * automated access, so JPDB links are stored as link-outs only (./jpdb.ts).
 */
export const URL_IMPORTERS: readonly UrlImporter[] = [
  anilistImporter,
  vndbImporter,
  jikanImporter,
  syosetuImporter,
  kakuyomuImporter,
  pixivImporter,
  aozoraImporter,
  mangadexImporter,
  boothImporter,
  melonbooksImporter,
  toranoanaImporter,
  erogamescapeImporter,
  dlsiteImporter,
  jitenImporter,
  imdbImporter,
  bookmeterImporter,
  bookwalkerImporter,
  cmoaImporter,
  shonenJumpPlusImporter,
  backloggdImporter,
  dmmImporter,
  youtubeImporter,
  spotifyImporter,
  podcastRssImporter,
];

export interface FoundImporter {
  importer: UrlImporter;
  parsed: ParsedImportUrl;
  url: URL;
}

/**
 * Exact-hostname routing: never substring matching, which would accept
 * `evil.com/?bookwalker.jp/`. http:// is upgraded only for hosts an importer lists.
 */
export function findImporter(rawUrl: string, importers: readonly UrlImporter[] = URL_IMPORTERS): FoundImporter | null {
  let url: URL;
  try {
    url = new URL(rawUrl.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  if (url.username || url.password || (url.port && url.port !== "443" && url.port !== "80")) return null;
  const host = url.hostname.toLowerCase();
  const importer = importers.find((i) => (i.matchHost ? i.matchHost(host) : i.hosts.includes(host)));
  if (!importer) return null;
  if (url.protocol === "http:") {
    url = new URL(url.toString().replace(/^http:/, "https:"));
    url.port = "";
  }
  const parsed = importer.parse(url);
  return parsed ? { importer, parsed, url } : null;
}

export function importersForType(type: MediaType): UrlImporter[] {
  return URL_IMPORTERS.filter((i) => i.mediaTypes.includes(type));
}

const IMPORT_TTL_MS = 7 * 24 * 3600 * 1000;

function cacheKey(found: FoundImporter, opts: ImportOptions): string {
  // The type hint and volume change what's fetched/produced, so they're part of the key.
  return `import:v2:${found.importer.source}:${found.parsed.sourceId}:${opts.hintType ?? "-"}:${opts.volume ?? "-"}`;
}

/** A visual novel from another site that links to VNDB takes VNDB's word on 18+ and the cover, when mirrored. */
async function withVnFlags(r: SearchResult): Promise<SearchResult> {
  if (r.source === "vndb" || r.mediaType !== "visual_novel") return r;
  const id = await vndbIdOf({ ...r, metadata: r.metadata ?? null }).catch(() => null);
  const vn = id ? (await getVnRecords([id]).catch(() => null))?.get(id) : null;
  if (!vn?.isAdult) return r;
  // VNDB rated its own image; only Jiten is known to reuse it.
  return { ...r, metadata: { ...r.metadata, adult: true, explicitCover: r.source === "jiten" ? vn.explicitCover : true } };
}

/** Last line of defence before a scraped row is shown or stored. */
function finalize(out: ImportResult): ImportResult {
  const r = out.result;
  const meta: ImportMetadata = { ...r.metadata, importedAt: new Date().toISOString() };
  if (meta.adult || meta.explicitCover) {
    // Covers show up in public feeds and profiles: marked so explicit ones render blurred
    // unless the viewer opted in, and both kinds are left out of server-rendered share images.
    meta.explicitCover = meta.explicitCover ?? true;
    const flags = { adult: meta.adult === true, explicit: meta.explicitCover };
    r.coverUrl = markCover(r.coverUrl, flags);
    r.bannerUrl = markCover(r.bannerUrl, flags);
  }
  r.title = r.title.slice(0, 500);
  if (r.titleNative) r.titleNative = r.titleNative.slice(0, 500);
  if (r.titleNative === r.title) r.titleNative = null;
  if (r.description && r.description.length > 2000) r.description = r.description.slice(0, 1999) + "…";
  r.metadata = meta;
  return out;
}

/**
 * Resolve a pasted link to one normalized row. Successful results are cached for a
 * week in the shared cache (so previewImport → addFromUrl refetches nothing);
 * failures never are. Always throws ImportError, whose message is user-safe.
 */
export async function importFromUrl(rawUrl: string, opts: ImportOptions = {}): Promise<ImportResult> {
  const found = findImporter(rawUrl);
  if (!found) throw new ImportError("unsupported", rawUrl.slice(0, 200));
  const key = cacheKey(found, opts);

  const cached = await cacheGet<ImportResult>(key, IMPORT_TTL_MS).catch(() => undefined);
  if (cached) return cached;

  try {
    const fetched = await found.importer.fetch(found.parsed, opts);
    const out = finalize({ ...fetched, result: await withVnFlags(fetched.result) });
    cacheSet(key, out).catch((err) => console.error("[import] failed to cache", key, err));
    return out;
  } catch (err) {
    const e = err instanceof ImportError ? err : new ImportError("parse", err instanceof Error ? err.message : String(err));
    console.warn("[import]", found.importer.source, found.parsed.sourceId, `${e.code}${e.detail != null ? ` (${e.detail})` : ""}`);
    throw e;
  }
}
