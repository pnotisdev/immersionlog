/*
 * Kakuyomu (kakuyomu.jp) web novel pages.
 * Extracts metadata from __NEXT_DATA__ (Apollo state) with OG meta fallback.
 */
import "server-only";
import type { MediaType } from "@/db/schema";
import { IMPORT_HOSTS } from "./hosts";
import { loadHtml, og, stripSiteSuffix, text } from "./html";
import { safeFetchText } from "./http";
import { cleanDescription, ImportError, type ImportResult, type SearchResult, type UrlImporter, yearFrom } from "./types";

const WORK_PATH_RE = /^\/works\/(\d{10,25})(?:\/|$)/;
const TITLE_SUFFIXES = [/\s*[-–—|｜]\s*カクヨム.*$/i];

interface KakuyomuWork {
  title?: string;
  introduction?: string;
  catchphrase?: string;
  genre?: string;
  serialStatus?: string;
  publishedAt?: string;
  totalCharacterCount?: number;
  publicEpisodeCount?: number;
  authorName?: string;
}

const GENRE_LABELS: Record<string, string> = {
  FANTASY: "Fantasy",
  ACTION: "Action",
  SF: "Sci-Fi",
  LOVE_STORY: "Romance",
  LOVE_COMEDY: "Rom-com",
  DRAMA: "Drama",
  HORROR: "Horror",
  MYSTERY: "Mystery",
  NONFICTION: "Non-fiction",
  HISTORY: "Historical",
  CRITICISM: "Essays & Criticism",
  OTHER: "Other",
};

const STATUS_LABELS: Record<string, string> = {
  COMPLETED: "Completed",
  RUNNING: "Ongoing",
};

function extractApolloWork(html: string, workId: string): KakuyomuWork | null {
  const $ = loadHtml(html);
  const raw = $("#__NEXT_DATA__").text().trim();
  if (!raw) return null;
  try {
    const data = JSON.parse(raw) as {
      props?: { pageProps?: { __APOLLO_STATE__?: Record<string, Record<string, unknown>> } };
    };
    const state = data.props?.pageProps?.__APOLLO_STATE__;
    if (!state || typeof state !== "object") return null;

    const work = state[`Work:${workId}`];
    if (!work || typeof work !== "object") return null;

    let authorName: string | undefined;
    const authorRef = (work.author as { __ref?: string } | undefined)?.__ref;
    if (authorRef && state[authorRef]) {
      const name = state[authorRef].activityName ?? state[authorRef].name;
      if (typeof name === "string" && name.trim()) authorName = name.trim();
    }

    return {
      title: typeof work.title === "string" ? work.title : undefined,
      introduction: typeof work.introduction === "string" ? work.introduction : undefined,
      catchphrase: typeof work.catchphrase === "string" ? work.catchphrase : undefined,
      genre: typeof work.genre === "string" ? work.genre : undefined,
      serialStatus: typeof work.serialStatus === "string" ? work.serialStatus : undefined,
      publishedAt: typeof work.publishedAt === "string" ? work.publishedAt : undefined,
      totalCharacterCount: typeof work.totalCharacterCount === "number" ? work.totalCharacterCount : undefined,
      publicEpisodeCount: typeof work.publicEpisodeCount === "number" ? work.publicEpisodeCount : undefined,
      authorName,
    };
  } catch {
    return null;
  }
}

export function parseKakuyomuHtml(
  html: string,
  workId: string,
  canonicalUrl: string,
  hintType?: MediaType,
): ImportResult {
  const $ = loadHtml(html);
  const apollo = extractApolloWork(html, workId);

  const title =
    apollo?.title?.trim() ||
    stripSiteSuffix(og($, "og:title"), TITLE_SUFFIXES) ||
    text($("h1")) ||
    stripSiteSuffix($("title").text(), TITLE_SUFFIXES);
  if (!title) throw new ImportError("no_title", workId);

  const description = apollo?.introduction || apollo?.catchphrase || og($, "og:description");
  const chars = typeof apollo?.totalCharacterCount === "number" && apollo.totalCharacterCount > 0 ? apollo.totalCharacterCount : null;
  const episodes = typeof apollo?.publicEpisodeCount === "number" && apollo.publicEpisodeCount > 0 ? apollo.publicEpisodeCount : null;

  const details: Record<string, string> = {};
  if (apollo?.authorName) details.Author = apollo.authorName;
  if (apollo?.genre) details.Genre = GENRE_LABELS[apollo.genre] ?? apollo.genre;
  if (apollo?.serialStatus) details.Status = STATUS_LABELS[apollo.serialStatus] ?? apollo.serialStatus;
  if (chars) details.Characters = chars.toLocaleString("en-US");
  if (episodes) details.Episodes = String(episodes);

  const mediaType: MediaType = hintType === "book" ? "book" : "light_novel";
  const result: SearchResult = {
    source: "kakuyomu",
    sourceId: workId,
    mediaType,
    title,
    titleNative: null,
    coverUrl: null,
    bannerUrl: null,
    year: yearFrom(apollo?.publishedAt ?? null),
    description: cleanDescription(description),
    externalUrl: canonicalUrl,
    totalAmount: chars ?? episodes,
    totalUnit: chars ? "characters" : episodes ? "chapters" : null,
    metadata: {
      language: "ja",
      ...(apollo?.authorName ? { authors: [apollo.authorName] } : {}),
      ...(chars ? { characterCount: chars } : {}),
      details,
    },
  };
  return { result, warnings: [] };
}

export const kakuyomuImporter: UrlImporter = {
  source: "kakuyomu",
  hosts: IMPORT_HOSTS.kakuyomu,
  mediaTypes: ["light_novel", "book"],
  parse(url) {
    const m = WORK_PATH_RE.exec(url.pathname);
    if (!m) return null;
    return { sourceId: m[1], canonicalUrl: `https://kakuyomu.jp/works/${m[1]}` };
  },
  async fetch(parsed, { hintType }) {
    const { text: html } = await safeFetchText(parsed.canonicalUrl, {
      allowedHosts: IMPORT_HOSTS.kakuyomu,
    });
    return parseKakuyomuHtml(html, parsed.sourceId, parsed.canonicalUrl, hintType);
  },
};
