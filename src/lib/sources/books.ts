import { markCover } from "@/lib/adult-cover";
import { cacheGet, cacheSet } from "@/lib/cache-store";
import { searchGoogleBooks } from "./google-books";
import { searchJitenBooks } from "./jiten";
import { hasJapanese, searchNdl } from "./ndl";
import type { SearchResponse, SearchResult } from "./types";

type BookType = "book" | "graded_reader";

const CACHE_TTL_MS = 7 * 24 * 3600 * 1000;
const MAX_RESULTS = 21;
/** How long the slow library search may hold up a page that already has the book. */
const GRACE_MS = 1_200;

const compact = (s: string) =>
  s
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\s・,、。.!！?？「」『』"'’“”-]/g, "");

/** The title without its subtitle, volume or edition: "十二歳 : 新装版 (2)" -> "十二歳". */
const mainTitle = (s: string) => compact(s.normalize("NFKC").split(/\s*[:(〈<【[]|\s+\d+$|\s+[上中下]$/)[0]);

/** Pieces of a book sold one by one, and bundles of volumes: rarely what someone means by the title. */
const FRAGMENT = /第\s*\d+\s*話|単話|分冊版|合本版|話売り/;

const authorsOf = (r: SearchResult) => {
  const a = r.metadata?.authors;
  return Array.isArray(a) ? a.filter((x): x is string => typeof x === "string") : [];
};

/** How well a book answers the query. Anything under 10 only mentions it somewhere. */
export function bookScore(q: string, r: SearchResult): number {
  const needle = compact(q);
  const titles = [r.title, r.titleNative ?? ""].filter(Boolean);
  const authors = compact(authorsOf(r).join(""));
  const tokens = q.trim().split(/\s+/).map(compact).filter(Boolean);
  const inTitle = (t: string) => titles.some((x) => compact(x).includes(t));

  let score = 0;
  if (titles.some((t) => compact(t) === needle)) score = 100;
  else if (tokens.length > 1 && tokens.every((t) => inTitle(t) || authors.includes(t)) && tokens.some((t) => titles.some((x) => mainTitle(x) === t))) score = 95;
  else if (titles.some((t) => mainTitle(t) === needle)) score = 80;
  else if (titles.some((t) => compact(t).startsWith(needle))) score = 60;
  else if (authors.includes(needle)) score = 55;
  else if (inTitle(needle)) score = 40;
  else if (tokens.length > 1 && tokens.every((t) => inTitle(t) || authors.includes(t))) score = 35;
  if (score === 0) return 0;

  // Decides between editions of the book itself; among looser matches, which are worth a tile.
  if (r.coverUrl) score += score >= 80 ? 6 : 25;
  // Jiten files books under their English or romaji title and names no author.
  if (r.source === "jiten") score -= 1;
  if (FRAGMENT.test(r.title)) score -= 30;
  return score;
}

const EROTIC = /羞恥|凌辱|陵辱|調教|熟女|牝|淫|姦|痴漢|性奴|官能小説|美姑|美人妻|巨乳|穢れ|喪服の未亡人|未亡人兄嫁/;
const MINOR = /(?<![一二三四五六七八九十\d])(?:十?[一二三四五六七八九]|十|1[0-7]|[1-9])[歳才]|少女|幼女|小学生|中学生|女子高生|女子校生/;

/**
 * NDL and Google list erotic fiction without always saying so. Titles that give it away
 * are marked 18+, so they follow the member's setting and stay off public pages like
 * everything else; ones that also point to a child are left out for everyone (null).
 */
export function screenBook(r: SearchResult): SearchResult | null {
  const adult = r.metadata?.adult === true || EROTIC.test(r.title);
  if (!adult) return r;
  return MINOR.test(r.title) ? null : { ...r, metadata: { ...r.metadata, adult: true, explicitCover: true } };
}

/** For search tiles, which show the cover as it comes: marked, so it's blurred where that applies. */
function screenHits(results: SearchResult[]): SearchResult[] {
  return results.flatMap((hit) => {
    const r = screenBook(hit);
    if (!r) return [];
    return r.metadata?.adult ? { ...r, coverUrl: markCover(r.coverUrl, { adult: true, explicit: true }) } : r;
  });
}

/**
 * One list out of several sources' answers: best match first, each book once. Editions of
 * a title by the same author count as one book, and the one with a cover stands for it.
 */
export function mergeBooks(q: string, lists: SearchResult[][]): SearchResult[] {
  const ranked = screenHits(lists.flat())
    .map((r, i) => ({ r, i, score: bookScore(q, r) }))
    .sort((a, b) => b.score - a.score || a.i - b.i);
  // Loose matches only when there's nothing better to show.
  const good = ranked.some((x) => x.score >= 10) ? ranked.filter((x) => x.score >= 10) : ranked;
  const kept: { titles: string[]; author: string }[] = [];
  const out: SearchResult[] = [];
  for (const { r } of good) {
    const names = [r.title, r.titleNative ?? ""].map(compact).filter(Boolean);
    const author = compact(authorsOf(r)[0] ?? "").replace(/(著|作|編|訳)$/, "");
    // A source that doesn't name the author can't tell two books apart: assume it's the same one.
    if (kept.some((k) => k.titles.some((x) => names.includes(x)) && (!k.author || !author || k.author.startsWith(author) || author.startsWith(k.author)))) continue;
    kept.push({ titles: names, author });
    out.push(r);
    if (out.length === MAX_RESULTS) break;
  }
  return out;
}

const settled = (p: Promise<SearchResponse>, name: string): Promise<{ ok: boolean; results: SearchResult[] }> =>
  p.then(
    (res) => ({ ok: true, results: res.results }),
    (err) => {
      console.warn(`[search] ${name} failed:`, err instanceof Error ? err.message : err);
      return { ok: false, results: [] };
    },
  );

/**
 * Books from Google Books (titles, authors, covers), the Jiten mirror (difficulty, covers)
 * and, for Japanese queries, NDL Search, which has everything published in Japan but takes
 * 4-13 seconds and answers alphabetically. The page waits for NDL only when the fast
 * sources don't have the title itself; its answer still goes into the shared cache, so
 * the next search for the same thing has it.
 */
export async function searchBooks(mediaType: BookType, q: string): Promise<SearchResponse> {
  const key = `books:v4:${mediaType}:${q.normalize("NFKC").trim().toLowerCase().replace(/\s+/g, " ")}`;
  const cached = await cacheGet<SearchResult[]>(key, CACHE_TTL_MS).catch(() => undefined);
  if (cached) return { results: cached };

  const japanese = hasJapanese(q);
  const fast = Promise.all([settled(searchJitenBooks(mediaType, q), "jiten books"), settled(searchGoogleBooks(mediaType, q), "google books")]);
  const ndl = japanese ? settled(searchNdl(mediaType, q), "ndl") : null;

  const lists = await fast;
  let results = mergeBooks(q, lists.map((l) => l.results));
  const save = (value: SearchResult[]) => {
    if (value.length) cacheSet(key, value).catch((err) => console.error("[search] failed to cache books", err));
  };

  if (!ndl) {
    if (results.length === 0) results = mergeBooks(q, [(await settled(searchNdl(mediaType, q), "ndl")).results]);
    if (lists.every((l) => l.ok)) save(results);
  } else {
    const all = ndl.then((late) => {
      const merged = mergeBooks(q, [...lists.map((l) => l.results), late.results]);
      if (late.ok && lists.every((l) => l.ok)) save(merged);
      return merged;
    });
    const found = results.some((r) => bookScore(q, r) >= 80);
    results = found ? await Promise.race([all, new Promise<SearchResult[]>((done) => setTimeout(() => done(results), GRACE_MS))]) : await all;
  }
  return { results };
}
