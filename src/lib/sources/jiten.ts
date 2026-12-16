/*
 * Jiten.moe client: deck search (with Kechimochi's progressive fallback), import from a
 * deck link, and the stats used to enrich items that came from another source.
 *
 * Reads go to the local catalog mirror first (src/lib/jiten-catalog.ts, filled by
 * `pnpm sync:jiten`). The live API is only asked when the mirror is empty (a fresh dev
 * database) or doesn't have a particular deck yet; what it returns is written through
 * to the mirror.
 *
 * Search fallback, media type table and child→parent value picking ported from
 * Kechimochi (src/jiten_api.ts, src/importers/jiten.ts), MIT License,
 * Copyright (c) 2026 Federico "Morg" Pareschi.
 */
import "server-only";
import { JITEN_ADULT_GENRE } from "@/lib/jiten-genres";
import { db as defaultDb, type Db } from "@/db";
import type { MediaType } from "@/db/schema";
import { cacheGet, cacheSet } from "@/lib/cache-store";
import { catalogHasDecks, catalogSubDecks, getCatalogDeck, type JitenApiDeck, searchCatalog, SUBDECK_PAGE, TOO_VAGUE, upsertJitenDecks } from "@/lib/jiten-catalog";
import { MEDIA_TYPE_META } from "@/lib/media";
import { IMPORT_HOSTS } from "./hosts";
import { safeFetchJson } from "./http";
import {
  coverOf,
  crossLinks,
  hasDate,
  hasNumber,
  hasText,
  type JitenDeck,
  JITEN_TO_TYPE,
  JITEN_TYPE_LABELS,
  jitenDeckUrl,
  jitenDetails,
  jitenStats,
  pickValue,
  STAT_LABELS,
  TYPE_TO_JITEN,
} from "./jiten-deck";
import {
  cleanDescription,
  type ImportResult,
  ImportError,
  type JitenStats,
  type SearchResponse,
  type SearchResult,
  type UrlImporter,
  yearFrom,
} from "./types";

export { type JitenDeck, JITEN_TO_TYPE, JITEN_TYPE_LABELS, jitenDeckUrl, jitenDetails, jitenStats, pickValue } from "./jiten-deck";

const API = "https://api.jiten.moe";
export const JITEN_API_HOSTS = ["api.jiten.moe"] as const;

/**
 * The API as observed 2026-09-23, rechecked 2026-12-12:
 *   GET /api/media-deck/get-media-decks?titleFilter=&mediaType=&offset=
 *     → { data: Deck[], totalItems, pageSize (always 50: `limit` is ignored), currentOffset }
 *     Only returns top-level decks (parentDeckId null). Without titleFilter it pages
 *     through the whole catalog (~20k decks).
 *   GET /api/media-deck/{id}/detail[?offset=]
 *     → { data: { parentDeck: Deck | null, mainDeck: Deck, subDecks: Deck[] (25/page) }, totalItems, … }
 *     Same Deck shape, except aliases is always [] here.
 */
export interface DetailPayload {
  data: { parentDeck: JitenDeck | null; mainDeck: JitenDeck; subDecks: JitenDeck[] };
  totalItems?: number;
}

interface SearchPayload {
  data: JitenDeck[];
  totalItems?: number;
}

/** Local mirror problems (e.g. the migration isn't applied yet) degrade to the live API, logged once. */
let mirrorWarned = false;
function mirrorFailed(err: unknown) {
  if (mirrorWarned) return;
  mirrorWarned = true;
  console.warn("[jiten] local catalog unavailable, using the live API:", err instanceof Error ? err.message : err);
}

async function mirrorReady(database: Db): Promise<boolean> {
  try {
    return await catalogHasDecks(database);
  } catch (err) {
    mirrorFailed(err);
    return false;
  }
}

/** Write live API results into the mirror so the next request is local. Never throws. */
async function writeThrough(database: Db, decks: (JitenDeck | null | undefined)[], childOrderStart?: number) {
  const list = decks.filter((d): d is JitenDeck => !!d);
  if (!list.length) return;
  try {
    await upsertJitenDecks(database, list as JitenApiDeck[], { origin: "detail", childOrderStart });
  } catch (err) {
    mirrorFailed(err);
  }
}

// --- Search -------------------------------------------------------------------------

const SEARCH_TTL_MS = 60 * 60 * 1000;

const PUNCTUATION = /[!！?？.。,:：;；~～()（）[\]［］{}｛｝]/g;
const DIGITS = /[0-9０-９]/g;

async function performSearch(query: string, jitenType: number | undefined): Promise<JitenDeck[]> {
  const url = new URL(`${API}/api/media-deck/get-media-decks`);
  url.searchParams.set("titleFilter", query);
  if (jitenType) url.searchParams.set("mediaType", String(jitenType));
  const json = await safeFetchJson<SearchPayload>(url, { allowedHosts: JITEN_API_HOSTS });
  const decks = json.data ?? [];
  const total = json.totalItems ?? decks.length;
  return total > TOO_VAGUE ? [] : decks;
}

type SearchRun = (query: string, jitenType: number | undefined) => Promise<JitenDeck[]>;

/** One query: with the type filter first, then without it. */
async function searchWithFallback(query: string, jitenType: number | undefined, run: SearchRun): Promise<JitenDeck[]> {
  const typed = await run(query, jitenType);
  if (typed.length > 0 || !jitenType) return typed;
  return run(query, undefined);
}

/**
 * Kechimochi's progressive fallback: exact → without punctuation → without digits →
 * drop the last word (up to 3 times). Titles from other sources rarely match Jiten's
 * exactly ("STEINS;GATE" vs "Steins;Gate 0", subtitles, volume numbers). `run` is the
 * single-query backend: the local mirror normally, the live API when it's empty, or a
 * stub in tests.
 */
export async function searchJitenDecks(title: string, type: MediaType | null, run: SearchRun = performSearch): Promise<JitenDeck[]> {
  const q = title.trim();
  if (!q) return [];
  const jitenType = type ? TYPE_TO_JITEN[type] : undefined;

  let results = await searchWithFallback(q, jitenType, run);
  if (results.length) return results;

  const noPunct = q.replace(PUNCTUATION, " ").replace(/\s+/g, " ").trim();
  if (noPunct && noPunct !== q) {
    results = await searchWithFallback(noPunct, jitenType, run);
    if (results.length) return results;
  }

  const noDigits = (noPunct || q).replace(DIGITS, "").replace(/\s+/g, " ").trim();
  if (noDigits && noDigits !== q && noDigits !== noPunct) {
    results = await searchWithFallback(noDigits, jitenType, run);
    if (results.length) return results;
  }

  let current = q;
  for (let i = 0; i < 3; i++) {
    const cut = Math.max(current.lastIndexOf(" "), current.lastIndexOf("　"));
    if (cut <= 0) break;
    current = current.slice(0, cut).trim();
    if (!current) break;
    results = await searchWithFallback(current, jitenType, run);
    if (results.length) return results;
  }
  return [];
}

/** Keep only what this module reads, so cache rows stay small. */
function slim(d: JitenDeck): JitenDeck {
  return {
    deckId: d.deckId,
    parentDeckId: d.parentDeckId ?? null,
    originalTitle: d.originalTitle,
    romajiTitle: d.romajiTitle ?? null,
    englishTitle: d.englishTitle ?? null,
    mediaType: d.mediaType,
    coverName: d.coverName ?? null,
    childrenDeckCount: d.childrenDeckCount ?? 0,
    description: d.description ?? null,
    releaseDate: d.releaseDate ?? null,
    characterCount: d.characterCount ?? null,
    wordCount: d.wordCount ?? null,
    uniqueKanjiCount: d.uniqueKanjiCount ?? null,
    difficultyRaw: d.difficultyRaw ?? null,
    uniqueWordCount: d.uniqueWordCount ?? null,
    sentenceCount: d.sentenceCount ?? null,
    dialoguePercentage: d.hideDialoguePercentage ? null : (d.dialoguePercentage ?? null),
    speechSpeed: d.speechSpeed ?? null,
    links: (d.links ?? []).map((l) => ({ linkType: l.linkType, url: l.url })),
  };
}

/**
 * Deck search: the local mirror when it has been synced (no network, no cache needed),
 * otherwise the live API cached for an hour in the shared cache.
 */
export async function searchJitenCached(title: string, type: MediaType | null, database: Db = defaultDb): Promise<JitenDeck[]> {
  const normalized = title.trim().toLowerCase().replace(/\s+/g, " ");
  if (await mirrorReady(database)) {
    try {
      return await searchJitenDecks(normalized, type, (q, t) => searchCatalog(database, q, t));
    } catch (err) {
      mirrorFailed(err);
    }
  }
  const key = `jiten:search:v1:${type ?? "any"}:${normalized}`;
  const hit = await cacheGet<JitenDeck[]>(key, SEARCH_TTL_MS).catch(() => undefined);
  if (hit) return hit;
  const decks = (await searchJitenDecks(normalized, type)).map(slim);
  cacheSet(key, decks).catch((err) => console.error("[jiten] failed to cache search:", err));
  return decks;
}

// --- Detail + stats -----------------------------------------------------------------

/** Live detail call. App code should prefer getJitenDeck / jitenSubDecks, which read the mirror first. */
export async function fetchJitenDetail(deckId: number, offset = 0): Promise<DetailPayload> {
  const url = new URL(`${API}/api/media-deck/${deckId}/detail`);
  if (offset > 0) url.searchParams.set("offset", String(offset));
  const json = await safeFetchJson<DetailPayload>(url, { allowedHosts: JITEN_API_HOSTS });
  if (!json.data?.mainDeck) throw new ImportError("not_found", `jiten deck ${deckId}`);
  return json;
}

/**
 * A deck and, for a sub-deck, its series: from the mirror, else the live API (then
 * written through, including the first page of its sub-decks). Throws ImportError.
 */
export async function getJitenDeck(deckId: number, database: Db = defaultDb): Promise<{ main: JitenDeck; parent: JitenDeck | null }> {
  try {
    const local = await getCatalogDeck(database, deckId);
    if (local) return { main: local.main, parent: local.parent };
  } catch (err) {
    mirrorFailed(err);
  }
  const { data } = await fetchJitenDetail(deckId);
  await writeThrough(database, [data.parentDeck, data.mainDeck]);
  await writeThrough(database, data.subDecks ?? [], 0);
  return { main: data.mainDeck, parent: data.parentDeck };
}

export function seriesWarnings(stats: JitenStats): string[] {
  return (stats.fromSeries ?? []).map((k) => `${STAT_LABELS[k as keyof typeof STAT_LABELS] ?? k} is for the whole series, not this entry.`);
}

function displayTitle(d: JitenDeck): string {
  return d.englishTitle || d.romajiTitle || d.originalTitle;
}

/** A deck (plus its series, for child decks) as an immersionlog row. */
export function deckToResult(main: JitenDeck, parent: JitenDeck | null, hintType?: MediaType): ImportResult {
  const warnings: string[] = [];
  const mediaType = hintType ?? JITEN_TO_TYPE[main.mediaType] ?? "other";
  const stats = jitenStats(main, parent);
  warnings.push(...seriesWarnings(stats));

  // Child decks are titled "Episode 1" / "Volume 3"; prefix the series name.
  const title = parent ? `${displayTitle(parent)} – ${displayTitle(main)}` : displayTitle(main);
  const native = parent ? `${parent.originalTitle} ${main.originalTitle}` : main.originalTitle;

  const description = pickValue(main.description, parent?.description, hasText);
  if (description.fromSeries) warnings.push("Using the series description.");
  const date = pickValue(main.releaseDate, parent?.releaseDate, hasDate);
  const cover = coverOf(main) ?? coverOf(parent);
  const adult = [...(main.genres ?? []), ...(parent?.genres ?? [])].includes(JITEN_ADULT_GENRE);

  // Only characters: Jiten doesn't know page or episode counts, and a character total
  // in a pages-tracked item would be meaningless.
  const useChars = MEDIA_TYPE_META[mediaType].defaultUnit === "characters" && stats.characterCount != null;

  const result: SearchResult = {
    source: "jiten",
    sourceId: String(main.deckId),
    mediaType,
    title,
    titleNative: native && native !== title ? native : null,
    coverUrl: cover,
    bannerUrl: null,
    year: yearFrom(date.value),
    description: cleanDescription(description.value),
    externalUrl: jitenDeckUrl(main.deckId),
    totalAmount: useChars ? stats.characterCount! : null,
    totalUnit: useChars ? "characters" : null,
    metadata: {
      jiten: stats,
      details: jitenDetails(stats),
      links: { ...crossLinks(parent), ...crossLinks(main) },
      ...(adult ? { adult: true } : {}),
    },
  };
  return { result, warnings };
}

/** Search box for types with no primary search API (game, drama CD). */
export async function searchJiten(type: MediaType, q: string): Promise<SearchResponse> {
  const decks = await searchJitenCached(q, type);
  // The user asked for this type; an untyped fallback hit is still added as one.
  return { results: decks.map((d) => deckToResult(d, null, type).result) };
}

/** Jiten's novels and non-fiction, for the book search. Its "Novel" also covers light novels. */
export async function searchJitenBooks(type: "book" | "graded_reader", q: string): Promise<SearchResponse> {
  const bookTypes = new Set([TYPE_TO_JITEN.light_novel, TYPE_TO_JITEN.book]);
  const decks = (await Promise.all([searchJitenCached(q, "light_novel"), searchJitenCached(q, "book")])).flat();
  const unique = new Map(decks.filter((d) => bookTypes.has(d.mediaType)).map((d) => [d.deckId, d]));
  return { results: [...unique.values()].map((d) => deckToResult(d, null, type).result) };
}

// --- Enrichment candidates (the "Link Jiten.moe deck" picker) ------------------------

export interface JitenCandidate {
  deckId: number;
  title: string;
  titleNative: string | null;
  typeLabel: string;
  coverUrl: string | null;
  childrenDeckCount: number;
  characterCount: number | null;
  difficulty: number | null;
}

function toCandidate(d: JitenDeck, parent: JitenDeck | null = null): JitenCandidate {
  const title = displayTitle(d);
  return {
    deckId: d.deckId,
    title,
    titleNative: d.originalTitle !== title ? d.originalTitle : null,
    typeLabel: JITEN_TYPE_LABELS[d.mediaType] ?? "Media",
    coverUrl: coverOf(d) ?? coverOf(parent),
    childrenDeckCount: d.childrenDeckCount ?? 0,
    characterCount: hasNumber(d.characterCount) ? d.characterCount : null,
    difficulty: hasNumber(d.difficultyRaw) ? Math.round(d.difficultyRaw * 100) / 100 : null,
  };
}

export async function jitenCandidates(title: string, type: MediaType, database: Db = defaultDb): Promise<JitenCandidate[]> {
  return (await searchJitenCached(title, type, database)).map((d) => toCandidate(d));
}

/** Volumes/episodes of a deck, 25 per page: mirrored children when complete, else the live API. */
export async function jitenSubDecks(deckId: number, offset = 0, database: Db = defaultDb): Promise<{ items: JitenCandidate[]; total: number }> {
  try {
    const local = await catalogSubDecks(database, deckId, offset, SUBDECK_PAGE);
    if (local) return { items: local.items.map((d) => toCandidate(d, local.parent)), total: local.total };
  } catch (err) {
    mirrorFailed(err);
  }
  const json = await fetchJitenDetail(deckId, offset);
  const parent = json.data.mainDeck;
  await writeThrough(database, [json.data.parentDeck, parent]);
  await writeThrough(database, json.data.subDecks, offset);
  return { items: json.data.subDecks.map((d) => toCandidate(d, parent)), total: json.totalItems ?? json.data.subDecks.length };
}

// --- URL importer -------------------------------------------------------------------

const DECK_PATH = /^\/decks\/(?:media\/)?(\d+)(?:\/|$)/;

export const jitenImporter: UrlImporter = {
  source: "jiten",
  hosts: IMPORT_HOSTS.jiten,
  fetchHosts: JITEN_API_HOSTS,
  mediaTypes: ["anime", "manga", "light_novel", "visual_novel", "movie", "series", "book", "game", "drama_cd", "podcast", "youtube"],
  parse(url) {
    // Current deck pages are /decks/media/{id}/detail; /decks/{id} is the older form
    // (Kechimochi's) and still worth accepting from old bookmarks.
    const m = DECK_PATH.exec(url.pathname);
    if (!m) return null;
    return { sourceId: m[1], canonicalUrl: jitenDeckUrl(Number(m[1])) };
  },
  async fetch(parsed, { hintType }) {
    const { main, parent } = await getJitenDeck(Number(parsed.sourceId));
    return deckToResult(main, parent, hintType);
  },
};
