import type { MediaType } from "@/db/schema";
import { cleanDescription, FETCH_TIMEOUT_MS, type SearchResponse, type SearchResult, yearFrom } from "./types";

// National Diet Library Search (free, no key): every book published in Japan, by title.
// openBD (free, no key) is ISBN-only but has covers and synopses, so it fills those in.
const NDL_ENDPOINT = "https://ndlsearch.ndl.go.jp/api/opensearch";
const OPENBD_ENDPOINT = "https://api.openbd.jp/v1/get";

// NDL is slow on uncached queries (1s to 25s+), so it gets far longer than the default.
const NDL_TIMEOUT_MS = 30_000;

type BookType = "book" | "graded_reader";

interface NdlBook {
  isbn: string;
  title: string;
  author: string | null;
  year: number | null;
  pages: number | null;
  url: string | null;
}

interface OpenBdBook {
  summary?: { cover?: string };
  onix?: { CollateralDetail?: { TextContent?: { Text?: string }[] } };
}

/** True when the query has kana or kanji, i.e. NDL will do better than Google Books. */
export function hasJapanese(q: string): boolean {
  return /[぀-ヿ㐀-鿿ｦ-ﾟ]/.test(q);
}

function decode(s: string): string {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

function tag(item: string, name: string): string | null {
  const m = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`).exec(item);
  return m ? decode(m[1]) : null;
}

function isbn13(raw: string): string | null {
  const digits = raw.replace(/[^\dX]/gi, "");
  return digits.length === 13 ? digits : null;
}

function parseItems(xml: string): NdlBook[] {
  const books: NdlBook[] = [];
  const seen = new Set<string>();
  for (const item of xml.split("<item>").slice(1)) {
    // Books only: the feed also returns DVDs, CDs and articles.
    if (!item.includes("<category>図書</category>")) continue;
    const isbnRaw = /<dc:identifier xsi:type="dcndl:ISBN">([^<]+)</.exec(item)?.[1];
    const isbn = isbnRaw ? isbn13(isbnRaw) : null;
    const title = tag(item, "dc:title");
    if (!isbn || !title || seen.has(isbn)) continue;
    seen.add(isbn);
    const pages = /(\d+)\s*p\b/.exec(tag(item, "dc:extent") ?? "");
    const author = tag(item, "author")?.split(",")[0]?.trim() || null;
    books.push({
      isbn,
      title,
      author,
      year: yearFrom(tag(item, "dc:date")),
      pages: pages ? Number(pages[1]) : null,
      url: tag(item, "link"),
    });
  }
  return books;
}

async function fetchNdl(params: Record<string, string>): Promise<NdlBook[]> {
  const url = new URL(NDL_ENDPOINT);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  const res = await fetch(url, { signal: AbortSignal.timeout(NDL_TIMEOUT_MS) });
  if (!res.ok) throw new Error(`NDL Search responded ${res.status}`);
  return parseItems(await res.text());
}

/** Covers and synopses by ISBN. Best effort: openBD being down just means no cover. */
async function fetchOpenBd(isbns: string[]): Promise<Map<string, OpenBdBook>> {
  const out = new Map<string, OpenBdBook>();
  if (isbns.length === 0) return out;
  try {
    const url = new URL(OPENBD_ENDPOINT);
    url.searchParams.set("isbn", isbns.join(","));
    const res = await fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    if (!res.ok) return out;
    const json = (await res.json()) as (OpenBdBook | null)[];
    json.forEach((b, i) => {
      if (b) out.set(isbns[i], b);
    });
  } catch {
    // ignore
  }
  return out;
}

function toResult(b: NdlBook, extra: OpenBdBook | undefined, mediaType: BookType): SearchResult {
  const cover = extra?.summary?.cover;
  const text = extra?.onix?.CollateralDetail?.TextContent?.find((t) => t.Text)?.Text;
  return {
    source: "ndl",
    sourceId: b.isbn,
    mediaType: mediaType as MediaType,
    title: b.title,
    titleNative: null,
    coverUrl: cover ? cover.replace(/^http:/, "https:") : null,
    bannerUrl: null,
    year: b.year,
    description: cleanDescription(text),
    externalUrl: b.url,
    totalAmount: b.pages && b.pages > 0 ? b.pages : null,
    totalUnit: b.pages && b.pages > 0 ? "pages" : null,
    metadata: { authors: b.author ? [b.author] : [], language: "ja", isbn: b.isbn },
  };
}

export async function searchNdl(mediaType: BookType, q: string): Promise<SearchResponse> {
  // NDL's relevance order is loose; titles containing the query go first (sort is stable).
  const hits = await fetchNdl({ title: q, mediatype: "books", cnt: "30" });
  const needle = q.replace(/\s+/g, "");
  const books = [...hits.filter((b) => b.title.replace(/\s+/g, "").includes(needle)), ...hits.filter((b) => !b.title.replace(/\s+/g, "").includes(needle))].slice(0, 12);
  const extra = await fetchOpenBd(books.map((b) => b.isbn));
  return { results: books.map((b) => toResult(b, extra.get(b.isbn), mediaType)) };
}

/** One book by ISBN-13, or null. */
export async function getNdlBook(isbn: string, mediaType: BookType): Promise<SearchResult | null> {
  if (!/^\d{13}$/.test(isbn)) return null;
  const book = (await fetchNdl({ isbn, cnt: "5" })).find((b) => b.isbn === isbn);
  if (!book) return null;
  const extra = await fetchOpenBd([isbn]);
  return toResult(book, extra.get(isbn), mediaType);
}
