import "server-only";
import type { MediaType } from "@/db/schema";
import { markAdultCover } from "@/lib/adult-cover";
import { IMPORT_HOSTS } from "./hosts";
import { absUrl, loadHtml, og, stripSiteSuffix, text, uniq } from "./html";
import { safeFetchText } from "./http";
import { cleanDescription, ImportError, type ImportResult, type SearchResult, type UrlImporter, yearFrom } from "./types";

const COVER_HOSTS = ["embed.pixiv.net", "i.pximg.net", "s.pximg.net", "public-img-comic.pximg.net"];
const TITLE_SUFFIXES = [/\s*[-–—|｜]\s*pixiv.*$/i, /\s*-\s*pixivコミック$/i];

interface PixivNovelEntry {
  title?: string;
  description?: string;
  userName?: string;
  characterCount?: number;
  xRestrict?: number;
  createDate?: string;
  coverUrl?: string;
  tags?: { tags?: { tag?: string }[] };
}

interface PixivSeriesEntry {
  title?: string;
  caption?: string;
  userName?: string;
  total?: number;
  publishedTotalCharacterCount?: number;
  xRestrict?: number;
  createDate?: string;
  cover?: { urls?: { original?: string; "480mw"?: string } };
  tags?: string[];
}

function parsePreloadData(html: string): Record<string, unknown> | null {
  const $ = loadHtml(html);
  const raw = $("#meta-preload-data").attr("content");
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export function parsePixivHtml(
  html: string,
  sourceId: string,
  canonicalUrl: string,
  hintType?: MediaType,
): ImportResult {
  const $ = loadHtml(html);
  const warnings: string[] = [];
  const preload = parsePreloadData(html);

  const [kind, id] = sourceId.split(":");

  if (kind === "novel" || kind === "novel_series") {
    const novelEntry =
      kind === "novel"
        ? ((preload?.novel as Record<string, PixivNovelEntry> | undefined)?.[id] ?? null)
        : null;
    const seriesEntry =
      kind === "novel_series"
        ? ((preload?.novelSeries as Record<string, PixivSeriesEntry> | undefined)?.[id] ?? null)
        : null;

    const title =
      novelEntry?.title?.trim() ||
      seriesEntry?.title?.trim() ||
      stripSiteSuffix(og($, "og:title"), TITLE_SUFFIXES) ||
      text($("h1")) ||
      stripSiteSuffix($("title").text(), TITLE_SUFFIXES);
    if (!title) throw new ImportError("no_title", sourceId);

    const author = novelEntry?.userName?.trim() || seriesEntry?.userName?.trim() || null;
    const charCount =
      typeof novelEntry?.characterCount === "number" && novelEntry.characterCount > 0
        ? novelEntry.characterCount
        : typeof seriesEntry?.publishedTotalCharacterCount === "number" && seriesEntry.publishedTotalCharacterCount > 0
          ? seriesEntry.publishedTotalCharacterCount
          : null;
    const episodes = typeof seriesEntry?.total === "number" && seriesEntry.total > 0 ? seriesEntry.total : null;
    const isAdult = (novelEntry?.xRestrict ?? seriesEntry?.xRestrict ?? 0) > 0 || /R-?18/i.test(og($, "og:title") ?? "");
    const rawTags = novelEntry
      ? (novelEntry.tags?.tags ?? []).map((t) => t.tag).filter((t): t is string => Boolean(t))
      : (seriesEntry?.tags ?? []);
    const tags = uniq(rawTags).filter((t) => !/^R-?18/i.test(t)).slice(0, 8);

    const rawCover =
      novelEntry?.coverUrl ??
      seriesEntry?.cover?.urls?.["480mw"] ??
      seriesEntry?.cover?.urls?.original ??
      og($, "og:image");
    let coverUrl = absUrl(rawCover, canonicalUrl);
    if (coverUrl && !COVER_HOSTS.includes(new URL(coverUrl).hostname)) {
      coverUrl = null;
      warnings.push("The cover image is on an unexpected host, so it wasn't imported.");
    }
    if (isAdult) coverUrl = markAdultCover(coverUrl);

    const description = novelEntry?.description || seriesEntry?.caption || og($, "og:description");
    const year = yearFrom(novelEntry?.createDate ?? seriesEntry?.createDate ?? null);

    const details: Record<string, string> = {};
    if (author) details.Author = author;
    if (charCount) details.Characters = charCount.toLocaleString("en-US");
    if (episodes) details.Episodes = String(episodes);
    if (tags.length) details.Tags = tags.slice(0, 5).join(", ");

    const mediaType: MediaType = hintType === "book" ? "book" : "light_novel";
    const result: SearchResult = {
      source: "pixiv",
      sourceId,
      mediaType,
      title,
      titleNative: title,
      coverUrl,
      bannerUrl: null,
      year,
      description: cleanDescription(description),
      externalUrl: canonicalUrl,
      totalAmount: charCount ?? episodes,
      totalUnit: charCount ? "characters" : episodes ? "chapters" : null,
      metadata: {
        language: "ja",
        ...(charCount ? { characterCount: charCount } : {}),
        ...(tags.length ? { tags } : {}),
        ...(isAdult ? { adult: true } : {}),
        ...(Object.keys(details).length ? { details } : {}),
      },
    };
    return { result, warnings };
  }

  // Pixiv Comic work
  let nextWork: Record<string, unknown> | null = null;
  const nextRaw = $("#__NEXT_DATA__").text().trim();
  if (nextRaw) {
    try {
      const data = JSON.parse(nextRaw) as { props?: { pageProps?: Record<string, unknown> } };
      const pp = data.props?.pageProps;
      if (pp?.work && typeof pp.work === "object") nextWork = pp.work as Record<string, unknown>;
    } catch {
      /* ignore malformed __NEXT_DATA__ */
    }
  }

  const title =
    (typeof nextWork?.name === "string" ? nextWork.name.trim() : null) ||
    stripSiteSuffix(og($, "og:title"), TITLE_SUFFIXES) ||
    text($("h1")) ||
    stripSiteSuffix($("title").text(), TITLE_SUFFIXES);
  if (!title) throw new ImportError("no_title", sourceId);

  const author = typeof nextWork?.author === "string" ? nextWork.author.trim() : null;
  const description =
    (typeof nextWork?.description === "string" ? nextWork.description : null) ||
    og($, "og:description");
  const totalStories = typeof nextWork?.totalStories === "number" && nextWork.totalStories > 0 ? nextWork.totalStories : null;
  const rawTags = Array.isArray(nextWork?.tags)
    ? nextWork.tags
        .map((t) => (typeof t === "string" ? t : (t as { name?: string })?.name))
        .filter((t): t is string => Boolean(t))
    : [];
  const tags = uniq(rawTags).slice(0, 8);

  const rawCover =
    (typeof nextWork?.thumbnailUrl === "string" ? nextWork.thumbnailUrl : null) ||
    og($, "og:image");
  let coverUrl = absUrl(rawCover, canonicalUrl);
  if (coverUrl && !COVER_HOSTS.includes(new URL(coverUrl).hostname)) {
    coverUrl = null;
    warnings.push("The cover image is on an unexpected host, so it wasn't imported.");
  }

  const details: Record<string, string> = {};
  if (author) details.Author = author;
  if (totalStories) details.Chapters = String(totalStories);
  if (tags.length) details.Tags = tags.slice(0, 5).join(", ");

  const mediaType: MediaType = hintType && ["manga", "light_novel", "book"].includes(hintType) ? hintType : "manga";
  return {
    result: {
      source: "pixiv",
      sourceId,
      mediaType,
      title,
      titleNative: title,
      coverUrl,
      bannerUrl: null,
      year: null,
      description: cleanDescription(description),
      externalUrl: canonicalUrl,
      totalAmount: totalStories,
      totalUnit: totalStories ? "chapters" : null,
      metadata: {
        language: "ja",
        ...(tags.length ? { tags } : {}),
        ...(Object.keys(details).length ? { details } : {}),
      },
    },
    warnings,
  };
}

export const pixivImporter: UrlImporter = {
  source: "pixiv",
  hosts: IMPORT_HOSTS.pixiv,
  mediaTypes: ["light_novel", "manga", "book"],
  parse(url) {
    const host = url.hostname.toLowerCase();
    if (host === "comic.pixiv.net") {
      const m = /^\/works\/(\d{1,12})(?:\/|$)/.exec(url.pathname);
      if (!m) return null;
      return {
        sourceId: `comic:${m[1]}`,
        canonicalUrl: `https://comic.pixiv.net/works/${m[1]}`,
      };
    }
    if (/^\/novel\/show\.php$/i.test(url.pathname)) {
      const id = url.searchParams.get("id");
      if (!id || !/^\d{1,12}$/.test(id)) return null;
      return {
        sourceId: `novel:${id}`,
        canonicalUrl: `https://www.pixiv.net/novel/show.php?id=${id}`,
      };
    }
    const sm = /^\/novel\/series\/(\d{1,12})(?:\/|$)/.exec(url.pathname);
    if (sm) {
      return {
        sourceId: `novel_series:${sm[1]}`,
        canonicalUrl: `https://www.pixiv.net/novel/series/${sm[1]}`,
      };
    }
    return null;
  },
  async fetch(parsed, { hintType }) {
    const { text: html } = await safeFetchText(parsed.canonicalUrl, {
      allowedHosts: IMPORT_HOSTS.pixiv,
    });
    return parsePixivHtml(html, parsed.sourceId, parsed.canonicalUrl, hintType);
  },
};
