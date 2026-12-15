/*
 * MangaDex (mangadex.org) — official free public API v5.
 * Covers manga, webtoons, one-shots, and doujinshi with Japanese titles, tags, and cover art.
 */
import "server-only";
import { IMPORT_HOSTS } from "./hosts";
import { safeFetchJson } from "./http";
import { cleanDescription, ImportError, type ImportResult, type SearchResult, type UrlImporter } from "./types";

const API_HOST = "api.mangadex.org";
const COVER_HOST = "uploads.mangadex.org";
const TITLE_PATH_RE = /^\/title\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:\/|$)/i;

export interface MangaDexPayload {
  data?: {
    id: string;
    attributes?: {
      title?: Record<string, string>;
      altTitles?: Record<string, string>[];
      description?: Record<string, string>;
      originalLanguage?: string;
      status?: string;
      year?: number | null;
      contentRating?: string;
      lastChapter?: string | null;
      lastVolume?: string | null;
      tags?: { attributes?: { name?: Record<string, string> } }[];
    };
    relationships?: {
      type: string;
      attributes?: { name?: string; fileName?: string };
    }[];
  };
}

function positiveInt(raw: string | null | undefined): number | null {
  if (!raw || !/^\d+$/.test(raw.trim())) return null;
  const n = Number(raw.trim());
  return n > 0 ? n : null;
}

export function fromMangaDexResponse(payload: MangaDexPayload, canonicalUrl: string): ImportResult {
  const m = payload.data;
  if (!m?.id || !m.attributes) throw new ImportError("not_found", canonicalUrl);
  const attr = m.attributes;

  const titles = attr.title ?? {};
  const altJa = (attr.altTitles ?? []).find((t) => typeof t.ja === "string")?.ja;
  const altRo = (attr.altTitles ?? []).find((t) => typeof t["ja-ro"] === "string")?.["ja-ro"];
  const titleNative = (titles.ja ?? altJa)?.trim() || null;
  const romaji = (titles["ja-ro"] ?? altRo)?.trim() || null;
  const title = (titles.en ?? romaji ?? titleNative ?? Object.values(titles)[0])?.trim();
  if (!title) throw new ImportError("no_title", m.id);

  const rels = m.relationships ?? [];
  const coverFile = rels.find((r) => r.type === "cover_art")?.attributes?.fileName;
  const coverUrl = coverFile ? `https://${COVER_HOST}/covers/${m.id}/${encodeURIComponent(coverFile)}.512.jpg` : null;
  const authors = rels
    .filter((r) => r.type === "author" || r.type === "artist")
    .map((r) => r.attributes?.name?.trim())
    .filter((n): n is string => Boolean(n));
  const uniqueAuthors = [...new Set(authors)];

  const tags = (attr.tags ?? [])
    .map((t) => t.attributes?.name?.en?.trim())
    .filter((n): n is string => Boolean(n))
    .slice(0, 5);

  const chapters = positiveInt(attr.lastChapter);
  const volumes = positiveInt(attr.lastVolume);
  const adult = attr.contentRating === "erotica" || attr.contentRating === "pornographic";

  const details: Record<string, string> = {};
  if (uniqueAuthors.length) details.Author = uniqueAuthors.slice(0, 3).join(", ");
  if (attr.status) details.Status = attr.status.charAt(0).toUpperCase() + attr.status.slice(1);
  if (tags.length) details.Tags = tags.join(", ");
  if (volumes) details.Volumes = String(volumes);

  const description = attr.description?.en ?? attr.description?.ja ?? Object.values(attr.description ?? {})[0] ?? null;

  const result: SearchResult = {
    source: "mangadex",
    sourceId: m.id.toLowerCase(),
    mediaType: "manga",
    title,
    titleNative: titleNative && titleNative !== title ? titleNative : null,
    coverUrl,
    bannerUrl: null,
    year: typeof attr.year === "number" && attr.year > 1900 ? attr.year : null,
    description: cleanDescription(description),
    externalUrl: canonicalUrl,
    totalAmount: chapters ?? volumes,
    totalUnit: chapters ? "chapters" : volumes ? "volumes" : null,
    metadata: {
      ...(romaji ? { romaji } : {}),
      ...(uniqueAuthors.length ? { authors: uniqueAuthors } : {}),
      ...(attr.originalLanguage ? { originalLanguage: attr.originalLanguage } : {}),
      ...(attr.status ? { status: attr.status } : {}),
      ...(tags.length ? { tags } : {}),
      // MangaDex rates the work, not the cover, so finalize() treats the cover as explicit too.
      ...(adult ? { adult: true, explicitCover: true } : {}),
      details,
    },
  };
  return { result, warnings: [] };
}

export const mangadexImporter: UrlImporter = {
  source: "mangadex",
  hosts: IMPORT_HOSTS.mangadex,
  fetchHosts: [API_HOST],
  mediaTypes: ["manga"],
  parse(url) {
    const m = TITLE_PATH_RE.exec(url.pathname);
    if (!m) return null;
    const id = m[1].toLowerCase();
    return { sourceId: id, canonicalUrl: `https://mangadex.org/title/${id}` };
  },
  async fetch(parsed) {
    const apiUrl = new URL(`https://${API_HOST}/manga/${parsed.sourceId}`);
    apiUrl.searchParams.append("includes[]", "cover_art");
    apiUrl.searchParams.append("includes[]", "author");
    apiUrl.searchParams.append("includes[]", "artist");
    const json = await safeFetchJson<MangaDexPayload>(apiUrl, { allowedHosts: [API_HOST] });
    return fromMangaDexResponse(json, parsed.canonicalUrl);
  },
};
