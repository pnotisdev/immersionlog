/*
 * Pure Jiten.moe helpers shared by the live client (./jiten.ts), the local catalog
 * mirror (src/lib/jiten-catalog.ts) and the sync job (src/lib/jiten-sync.ts). No I/O.
 *
 * Media type table and child→parent value picking ported from Kechimochi
 * (src/jiten_api.ts, src/importers/jiten.ts), MIT License,
 * Copyright (c) 2026 Federico "Morg" Pareschi.
 */
import type { MediaSource, MediaType } from "@/db/schema";
import type { JitenStats } from "./types";

export const JITEN_CDN_HOST = "cdn.jiten.moe";

/**
 * A deck as the API returns it (fields this app doesn't read are omitted). See ./jiten.ts
 * for the endpoints. Child decks (episodes, volumes) are sparse: no english/romaji
 * title, coverName "nocover.jpg", description "", releaseDate "0001-01-01T00:00:00" —
 * but they do carry their own numeric stats. difficultyRaw is 0–5; -1 means "not computed".
 */
export interface JitenDeck {
  deckId: number;
  parentDeckId: number | null;
  originalTitle: string;
  romajiTitle: string | null;
  englishTitle: string | null;
  mediaType: number;
  coverName: string | null;
  childrenDeckCount: number;
  description?: string | null;
  releaseDate?: string | null;
  characterCount?: number | null;
  wordCount?: number | null;
  uniqueKanjiCount?: number | null;
  difficultyRaw?: number | null;
  uniqueWordCount?: number | null;
  sentenceCount?: number | null;
  dialoguePercentage?: number | null;
  hideDialoguePercentage?: boolean | null;
  speechSpeed?: number | null;
  runtimeSeconds?: number | null;
  /** Only on the list endpoint; detail payloads always send []. */
  aliases?: string[] | null;
  links?: { linkType: number; url: string }[];
  /** Jiten genre ids; 18 is "Adult Only" (src/lib/jiten-genres.ts). */
  genres?: number[] | null;
}

// --- Media types --------------------------------------------------------------------

/** Jiten mediaType → immersionlog type. The preview lets the user switch (Novel → book, Audio → podcast). */
export const JITEN_TO_TYPE: Record<number, MediaType> = {
  1: "anime",
  2: "series",
  3: "movie",
  4: "light_novel",
  5: "book",
  6: "game",
  7: "visual_novel",
  8: "light_novel",
  9: "manga",
  10: "drama_cd",
  11: "youtube",
};

export const JITEN_TYPE_LABELS: Record<number, string> = {
  1: "Anime",
  2: "Drama",
  3: "Movie",
  4: "Novel",
  5: "Non-fiction",
  6: "Video game",
  7: "Visual novel",
  8: "Web novel",
  9: "Manga",
  10: "Audio",
  11: "YouTube",
};

/** immersionlog type → Jiten search filter. Unmapped types search every Jiten type. */
export const TYPE_TO_JITEN: Partial<Record<MediaType, number>> = {
  anime: 1,
  series: 2,
  movie: 3,
  light_novel: 4,
  book: 5,
  game: 6,
  visual_novel: 7,
  manga: 9,
  drama_cd: 10,
  podcast: 10,
  youtube: 11,
};

/**
 * Which immersionlog types a Jiten deck type may stand for when a cross-link joins the
 * two. Loose on purpose (an anime film can be Jiten "Movie" or "Anime"; a light novel
 * can be "Novel" or "Web novel"), but it stops a manga deck from enriching the light
 * novel or anime that a stray link happens to point at.
 */
const TYPE_FITS: Record<number, readonly MediaType[]> = {
  1: ["anime", "movie", "series"],
  2: ["series", "anime", "movie"],
  3: ["movie", "anime", "series"],
  4: ["light_novel", "book"],
  5: ["book", "light_novel", "graded_reader"],
  6: ["game", "visual_novel"],
  7: ["visual_novel", "game"],
  8: ["light_novel", "book"],
  9: ["manga"],
  10: ["drama_cd", "podcast", "other_listening"],
  11: ["youtube", "podcast", "other_listening"],
};

export function jitenTypeFits(jitenType: number, type: MediaType): boolean {
  return TYPE_FITS[jitenType]?.includes(type) ?? false;
}

// --- URLs ---------------------------------------------------------------------------

export function jitenDeckUrl(deckId: number): string {
  return `https://jiten.moe/decks/media/${deckId}/detail`;
}

/** Only covers actually on Jiten's CDN; child decks' "nocover.jpg" and anything else → null. */
export function jitenCoverUrl(coverName: string | null | undefined): string | null {
  if (!coverName) return null;
  try {
    const u = new URL(coverName);
    return u.protocol === "https:" && u.hostname === JITEN_CDN_HOST ? u.toString() : null;
  } catch {
    return null;
  }
}

export function coverOf(deck: JitenDeck | null | undefined): string | null {
  return jitenCoverUrl(deck?.coverName);
}

// --- Cross-links --------------------------------------------------------------------

/** Keys for links with no immersionlog source. */
export type JitenLinkKey = MediaSource | "igdb" | "amazon" | "web";

export interface ParsedJitenLink {
  source: JitenLinkKey;
  /** Exactly media_items.source_id's format for that source, or null when it can't identify an item. */
  sourceId: string | null;
  url: string;
}

const onHost = (host: string, domain: string) => host === domain || host.endsWith(`.${domain}`);

/**
 * Jiten link → (source, sourceId), with sourceId shaped like each importer's
 * (anilist "154587", jikan "anime:52991", vndb "v17", tmdb "tv:65693", syosetu
 * "n2267be" / "r18:n4285fy", …). Matching goes by hostname rather than Jiten's linkType
 * (observed 2026-12: 1 web, 2 VNDB, 3 TMDB, 4 AniList, 5 MAL, 6 Google Books, 7 IMDb,
 * 8 IGDB, 9 Syosetu, 10 Bookmeter, 11 Amazon, 12 YouTube, 13 Kakuyomu), so a new link
 * type to a known site still maps. Null only for a malformed or non-http(s) URL.
 */
export function parseJitenLink(raw: string): ParsedJitenLink | null {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return null;
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  const host = u.hostname.toLowerCase();
  const path = u.pathname;
  const url = u.toString();
  const out = (source: JitenLinkKey, sourceId: string | null = null): ParsedJitenLink => ({ source, sourceId, url });
  let m: RegExpExecArray | null;

  if (onHost(host, "anilist.co")) return out("anilist", (m = /^\/(?:anime|manga)\/(\d{1,9})(?:\/|$)/.exec(path)) ? m[1] : null);
  if (onHost(host, "myanimelist.net")) return out("jikan", (m = /^\/(anime|manga)\/(\d{1,9})(?:\/|$)/.exec(path)) ? `${m[1]}:${m[2]}` : null);
  if (onHost(host, "vndb.org")) return out("vndb", (m = /^\/(v\d{1,7})(?:\/|$)/i.exec(path)) ? m[1].toLowerCase() : null);
  if (onHost(host, "themoviedb.org")) return out("tmdb", (m = /^\/(movie|tv)\/(\d{1,9})(?:[-/]|$)/.exec(path)) ? `${m[1]}:${m[2]}` : null);
  if (onHost(host, "imdb.com")) return out("imdb", (m = /^\/title\/(tt\d{5,10})(?:\/|$)/.exec(path)) ? m[1] : null);
  if (host === "ncode.syosetu.com" || host === "novel18.syosetu.com") {
    m = /^\/(n\d{4}[a-z]{1,2})(?:\/|$)/i.exec(path);
    if (!m) return out("syosetu");
    const ncode = m[1].toLowerCase();
    return out("syosetu", host === "novel18.syosetu.com" ? `r18:${ncode}` : ncode);
  }
  if (onHost(host, "bookmeter.com")) return out("bookmeter", (m = /^\/books\/(\d{1,12})(?:\/|$)/.exec(path)) ? m[1] : null);
  if (host === "www.googleapis.com" || /^(?:books|www)\.google\.[a-z.]+$/.test(host)) {
    const id =
      /^\/books\/v1\/volumes\/([\w-]{8,20})$/.exec(path)?.[1] ??
      /^\/books\/edition\/[^/]*\/([\w-]{8,20})$/.exec(path)?.[1] ??
      (path === "/books" ? u.searchParams.get("id") : null);
    return out("google_books", id && /^[\w-]{8,20}$/.test(id) ? id : null);
  }
  if (onHost(host, "youtube.com") || host === "youtu.be") {
    const v =
      host === "youtu.be"
        ? path.slice(1).split("/")[0]
        : path === "/watch"
          ? u.searchParams.get("v")
          : /^\/(?:shorts|live|embed|v)\/([^/?#]+)/.exec(path)?.[1] ?? null;
    if (v && /^[\w-]{11}$/.test(v)) return out("youtube", v);
    const list = path === "/playlist" ? u.searchParams.get("list") : null;
    if (list && /^[\w-]{10,64}$/.test(list)) return out("youtube", `playlist:${list}`);
    const ch = /^\/channel\/(UC[\w-]{20,30})(?:\/|$)/.exec(path);
    if (ch) return out("youtube", `channel:${ch[1]}`);
    const handle = /^\/@([\w.-]{2,64})(?:\/|$)/.exec(path);
    if (handle) return out("youtube", `handle:${handle[1].toLowerCase()}`);
    return out("youtube", null);
  }
  if (onHost(host, "igdb.com")) return out("igdb");
  if (/(?:^|\.)amazon\.[a-z.]+$/.test(host)) return out("amazon");
  if (onHost(host, "kakuyomu.jp")) {
    m = /^\/works\/(\d{10,25})(?:\/|$)/.exec(path);
    return out("kakuyomu", m ? m[1] : null);
  }
  return out("web");
}

/** Links to sites that are immersionlog sources, for metadata.links on an imported deck. */
export function crossLinks(deck: Pick<JitenDeck, "links"> | null | undefined): Partial<Record<MediaSource, string>> {
  const out: Partial<Record<MediaSource, string>> = {};
  for (const l of deck?.links ?? []) {
    const p = parseJitenLink(l.url);
    if (!p || !p.url.startsWith("https:")) continue;
    if (p.source === "igdb" || p.source === "amazon" || p.source === "web") continue;
    out[p.source] ??= p.url;
  }
  return out;
}

// --- Search text --------------------------------------------------------------------

const NOT_SEARCHED = /[\p{P}\p{S}\p{Z}\s]+/gu;

/**
 * One title in the form the local mirror searches: NFKC (full-width → ASCII, half-width
 * kana → full), lowercased, with spaces, punctuation and symbols removed, so "STEINS;GATE",
 * "Steins Gate" and "ｓｔｅｉｎｓ・ｇａｔｅ" all compare equal.
 */
export function compactTitle(title: string): string {
  return title.normalize("NFKC").toLowerCase().replace(NOT_SEARCHED, "");
}

/** jiten_decks.search_text: every distinct compact title/alias, one per line. */
export function deckSearchText(titles: (string | null | undefined)[]): string | null {
  const set = new Set<string>();
  for (const t of titles) {
    const c = t ? compactTitle(t) : "";
    if (c) set.add(c);
  }
  return set.size ? [...set].join("\n") : null;
}

// --- Stats --------------------------------------------------------------------------

export const hasNumber = (v: number | null | undefined): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0;
const positive = (v: number | null | undefined): v is number => typeof v === "number" && Number.isFinite(v) && v > 0;
export const hasText = (v: string | null | undefined): v is string => typeof v === "string" && v.trim().length > 0;
export const hasDate = (v: string | null | undefined): v is string => hasText(v) && !v.startsWith("0001-");

/** Prefer the child's value, fall back to the series' (Kechimochi's pickValue). */
export function pickValue<T>(child: T | null | undefined, series: T | null | undefined, usable: (v: T | null | undefined) => v is T) {
  if (usable(child)) return { value: child, fromSeries: false };
  if (usable(series)) return { value: series, fromSeries: true };
  return { value: undefined, fromSeries: false };
}

type StatKey = Exclude<keyof JitenStats, "deckId" | "parentDeckId" | "fromSeries" | "fetchedAt" | "channelBaseline" | "runtimeSeconds">;

const round = (digits: number) => (v: number) => Math.round(v * 10 ** digits) / 10 ** digits;
const dialogue = (d: JitenDeck | null | undefined) => (d?.hideDialoguePercentage ? null : d?.dialoguePercentage);

// [stat key, how to read it off a deck, which values count, rounding]. Zero is a real
// count for the original four; for the newer ones Jiten uses 0 for "not computed"
// (anime have sentenceCount 0, novels speechSpeed 0), so only positive values count.
const STAT_FIELDS: [StatKey, (d: JitenDeck | null | undefined) => number | null | undefined, (v: number | null | undefined) => v is number, ((v: number) => number)?][] = [
  ["characterCount", (d) => d?.characterCount, hasNumber],
  ["wordCount", (d) => d?.wordCount, hasNumber],
  ["uniqueKanji", (d) => d?.uniqueKanjiCount, hasNumber],
  ["difficulty", (d) => d?.difficultyRaw, hasNumber, round(2)],
  ["uniqueWords", (d) => d?.uniqueWordCount, positive],
  ["sentenceCount", (d) => d?.sentenceCount, positive],
  ["dialoguePercentage", dialogue, positive, round(1)],
  ["speechSpeed", (d) => d?.speechSpeed, positive, round(1)],
];

export const STAT_LABELS: Record<StatKey, string> = {
  characterCount: "Character count",
  wordCount: "Word count",
  uniqueKanji: "Unique kanji",
  difficulty: "Jiten difficulty",
  uniqueWords: "Unique words",
  sentenceCount: "Sentence count",
  dialoguePercentage: "Dialogue share",
  speechSpeed: "Speech speed",
};

export function jitenStats(main: JitenDeck, parent: JitenDeck | null, fetchedAt = new Date().toISOString()): JitenStats {
  const stats: JitenStats = { deckId: main.deckId, parentDeckId: main.parentDeckId ?? null, fetchedAt };
  const fromSeries: string[] = [];
  for (const [key, read, usable, fmt] of STAT_FIELDS) {
    const picked = pickValue(read(main), read(parent), usable);
    if (picked.value === undefined) continue;
    stats[key] = fmt ? fmt(picked.value) : picked.value;
    if (picked.fromSeries) fromSeries.push(key);
  }
  if (positive(main.runtimeSeconds)) {
    stats.runtimeSeconds = Math.round(main.runtimeSeconds);
  }
  if (fromSeries.length) stats.fromSeries = fromSeries;
  return stats;
}

/** The "Details" list a Jiten-sourced item carries (the media page hides it next to the Jiten card). */
export function jitenDetails(stats: JitenStats): Record<string, string> {
  const details: Record<string, string> = {};
  if (stats.characterCount != null) details["Character count"] = stats.characterCount.toLocaleString("en-US");
  if (stats.wordCount != null) details["Word count"] = stats.wordCount.toLocaleString("en-US");
  if (stats.uniqueKanji != null) details["Unique kanji"] = stats.uniqueKanji.toLocaleString("en-US");
  if (stats.difficulty != null) details["Jiten difficulty"] = `${stats.difficulty.toFixed(2)} / 5`;
  return details;
}

/** Same numbers? (fetchedAt aside), so the refresh job only rewrites rows that changed. */
export function sameJitenStats(a: JitenStats | null | undefined, b: JitenStats): boolean {
  if (!a || a.deckId !== b.deckId || (a.parentDeckId ?? null) !== b.parentDeckId) return false;
  for (const [key] of STAT_FIELDS) if ((a[key] ?? null) !== (b[key] ?? null)) return false;
  if ((a.runtimeSeconds ?? null) !== (b.runtimeSeconds ?? null)) return false;
  return (a.fromSeries ?? []).join() === (b.fromSeries ?? []).join();
}
