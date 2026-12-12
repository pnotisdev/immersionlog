/*
 * Shousetsuka ni Narou (Syosetu) web novels via the official free Narou Novel API v2.
 * No API key required: https://api.syosetu.com/novelapi/api/
 */
import "server-only";
import type { MediaType } from "@/db/schema";
import { IMPORT_HOSTS } from "./hosts";
import { safeFetchJson } from "./http";
import {
  cleanDescription,
  ImportError,
  type ImportResult,
  type ParsedImportUrl,
  type SearchResponse,
  type SearchResult,
  type UrlImporter,
  yearFrom,
} from "./types";

const API_HOST = "api.syosetu.com";
const ENDPOINT = `https://${API_HOST}/novelapi/api/`;
const OF_FIELDS = "t-n-w-s-ga-l-gf-gl-g-e";
const NCODE_RE = /^(n\d{4}[a-z]{1,2})$/i;

export interface SyosetuNovel {
  title?: string;
  ncode?: string;
  writer?: string;
  story?: string;
  genre?: number;
  general_firstup?: string;
  general_lastup?: string;
  end?: number;
  general_all_no?: number;
  length?: number;
}

/** Pure: parse an ncode from ncode.syosetu.com (or novel18.syosetu.com → r18:<ncode>). */
export function parseSyosetuUrl(url: URL): ParsedImportUrl | null {
  const seg = url.pathname.split("/").find(Boolean);
  if (!seg) return null;
  const m = NCODE_RE.exec(seg);
  if (!m) return null;
  const ncode = m[1].toLowerCase();
  const host = url.hostname.toLowerCase();
  if (host === "novel18.syosetu.com") {
    return { sourceId: `r18:${ncode}`, canonicalUrl: `https://novel18.syosetu.com/${ncode}/` };
  }
  if (host !== "ncode.syosetu.com") return null;
  return { sourceId: ncode, canonicalUrl: `https://ncode.syosetu.com/${ncode}/` };
}

/** Convert a Narou Novel API object into an immersionlog SearchResult. */
export function fromSyosetuNovel(n: SyosetuNovel, hintType?: MediaType): SearchResult {
  const title = n.title?.trim();
  const ncode = n.ncode?.trim().toLowerCase();
  if (!title || !ncode || !NCODE_RE.test(ncode)) {
    throw new ImportError("no_title", n.ncode);
  }
  const mediaType: MediaType = hintType === "book" ? "book" : "light_novel";
  const chars = typeof n.length === "number" && n.length > 0 ? n.length : null;
  const chapters = typeof n.general_all_no === "number" && n.general_all_no > 0 ? n.general_all_no : null;

  const details: Record<string, string> = {};
  if (n.writer?.trim()) details.Author = n.writer.trim();
  if (chars) details.Characters = chars.toLocaleString("en-US");
  if (chapters) details.Chapters = String(chapters);
  if (typeof n.end === "number") details.Status = n.end === 0 ? "Completed" : "Ongoing";
  if (n.general_firstup) details.Published = n.general_firstup.slice(0, 10);

  return {
    source: "syosetu",
    sourceId: ncode,
    mediaType,
    title,
    titleNative: null,
    coverUrl: null,
    bannerUrl: null,
    year: yearFrom(n.general_firstup),
    description: cleanDescription(n.story),
    externalUrl: `https://ncode.syosetu.com/${ncode}/`,
    totalAmount: chars ?? chapters,
    totalUnit: chars ? "characters" : chapters ? "chapters" : null,
    metadata: {
      authors: n.writer?.trim() ? [n.writer.trim()] : [],
      language: "ja",
      ncode,
      ...(chapters ? { chapters } : {}),
      ...(chars ? { characterCount: chars } : {}),
      details,
    },
  };
}

type NarouApiResponse = ({ allcount?: number } & SyosetuNovel)[];

export async function searchSyosetu(q: string, hintType?: MediaType): Promise<SearchResponse> {
  const url = new URL(ENDPOINT);
  url.searchParams.set("out", "json");
  url.searchParams.set("lim", "8");
  url.searchParams.set("order", "hyoka");
  url.searchParams.set("word", q);
  url.searchParams.set("of", OF_FIELDS);
  const rows = await safeFetchJson<NarouApiResponse>(url, { allowedHosts: [API_HOST] });
  const results: SearchResult[] = [];
  for (const row of rows.slice(1)) {
    try {
      results.push(fromSyosetuNovel(row, hintType));
    } catch {
      /* skip malformed row */
    }
  }
  return { results };
}

export async function getSyosetu(ncode: string, hintType?: MediaType): Promise<SearchResult | null> {
  if (!NCODE_RE.test(ncode.trim())) return null;
  const clean = ncode.trim().toLowerCase();
  try {
    return (await syosetuImporter.fetch({ sourceId: clean, canonicalUrl: `https://ncode.syosetu.com/${clean}/` }, { hintType })).result;
  } catch (err) {
    if (err instanceof ImportError && err.code === "not_found") return null;
    throw err;
  }
}

export const syosetuImporter: UrlImporter = {
  source: "syosetu",
  hosts: IMPORT_HOSTS.syosetu,
  fetchHosts: [API_HOST],
  mediaTypes: ["light_novel", "book"],
  parse: parseSyosetuUrl,
  async fetch(parsed, options): Promise<ImportResult> {
    if (parsed.sourceId.startsWith("r18:")) {
      throw new ImportError("adult_disabled", parsed.sourceId);
    }
    const url = new URL(ENDPOINT);
    url.searchParams.set("out", "json");
    url.searchParams.set("ncode", parsed.sourceId);
    url.searchParams.set("of", OF_FIELDS);
    const rows = await safeFetchJson<NarouApiResponse>(url, { allowedHosts: [API_HOST] });
    const novel = rows[1];
    if (!novel) throw new ImportError("not_found", parsed.sourceId);
    return { result: fromSyosetuNovel(novel, options.hintType), warnings: [] };
  },
};
