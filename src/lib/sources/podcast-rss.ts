import "server-only";
import { IMPORT_HOSTS } from "./hosts";
import { absUrl, loadXml } from "./html";
import { safeFetchText } from "./http";
import { cleanDescription, ImportError, type ImportResult, type SearchResult, type UrlImporter, yearFrom } from "./types";

const PODCAST_COVER_HOSTS = [
  "d3t3ozftmdmh3i.cloudfront.net",
  "d3ctxlq1ktw2nl.cloudfront.net",
  "images.transistor.fm",
  "cdn.rebuild.fm",
  "storage.buzzsprout.com",
  "megaphone.imgix.net",
  "image.simplecastcdn.com",
  "assets.pippa.io",
  "pbcdn1.podbean.com",
  "ssl-static.libsyn.com",
  "artwork.captivate.fm",
  "media.redcircle.com",
  "is1-ssl.mzstatic.com",
  "image.listen.style",
  "cdn.stand.fm",
  "substackcdn.com",
];

/** Parses `<itunes:duration>` strings: "HH:MM:SS", "MM:SS", or total seconds -> seconds. */
export function parseItunesDuration(raw: string | null | undefined): number | null {
  const s = raw?.trim();
  if (!s) return null;
  if (/^\d+$/.test(s)) {
    const sec = Number(s);
    return sec > 0 ? sec : null;
  }
  const parts = s.split(":").map((p) => Number(p));
  if (parts.some((p) => !Number.isFinite(p) || p < 0)) return null;
  if (parts.length === 2) return parts[0] * 60 + parts[1] || null;
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2] || null;
  return null;
}

export function parsePodcastRssXml(xml: string, sourceId: string, canonicalUrl: string): ImportResult {
  const $ = loadXml(xml);
  const warnings: string[] = [];
  const channel = $("rss > channel").first();
  if (!channel.length) throw new ImportError("parse", "Not a valid RSS podcast feed");

  const title = channel.children("title").first().text().trim();
  if (!title) throw new ImportError("no_title", sourceId);

  const description =
    channel.children("itunes\\:summary").first().text().trim() ||
    channel.children("description").first().text().trim() ||
    null;
  const author =
    channel.children("itunes\\:author").first().text().trim() ||
    channel.children("author").first().text().trim() ||
    null;
  const language = channel.children("language").first().text().trim() || null;

  const categories = new Set<string>();
  channel.find("itunes\\:category").each((_, el) => {
    const cat = $(el).attr("text")?.trim();
    if (cat) categories.add(cat);
  });

  const rawCover =
    channel.children("itunes\\:image").first().attr("href") ??
    channel.children("image").children("url").first().text().trim() ??
    null;
  let coverUrl = absUrl(rawCover, canonicalUrl);
  if (coverUrl && !PODCAST_COVER_HOSTS.includes(new URL(coverUrl).hostname)) {
    coverUrl = null;
    warnings.push("Podcast artwork is on an unrecognized CDN host, so it wasn't imported.");
  }

  const items = channel.children("item");
  const episodeCount = items.length;
  const durations: number[] = [];
  let latestDate: string | null = null;

  items.each((idx, el) => {
    const item = $(el);
    if (idx === 0) latestDate = item.children("pubDate").first().text().trim() || null;
    const durRaw = item.children("itunes\\:duration").first().text() || item.find("enclosure").attr("length");
    const sec = parseItunesDuration(durRaw);
    if (sec && sec <= 12 * 3600) durations.push(sec);
  });

  const totalDurSec = durations.reduce((a, b) => a + b, 0);
  const avgMinutes = durations.length ? Math.max(1, Math.round(totalDurSec / durations.length / 60)) : null;

  const details: Record<string, string> = {};
  if (author) details.Host = author;
  if (episodeCount > 0) details.Episodes = String(episodeCount);
  if (avgMinutes) details["Avg. episode"] = `${avgMinutes} min`;
  if (totalDurSec > 0) {
    const totalHours = Math.round((totalDurSec / 3600) * 10) / 10;
    details["Total runtime"] = `${totalHours} h`;
  }
  if (language) details.Language = language;

  let year: number | null = null;
  if (latestDate) {
    const parsedYear = new Date(latestDate).getFullYear();
    if (Number.isFinite(parsedYear)) year = parsedYear;
    else year = yearFrom(latestDate);
  }

  const tags = [...categories].slice(0, 6);
  const result: SearchResult = {
    source: "podcast_rss",
    sourceId,
    mediaType: "podcast",
    title,
    titleNative: language?.startsWith("ja") ? title : null,
    coverUrl,
    bannerUrl: null,
    year,
    description: cleanDescription(description),
    externalUrl: canonicalUrl,
    totalAmount: episodeCount > 0 ? episodeCount : null,
    totalUnit: episodeCount > 0 ? "episodes" : null,
    metadata: {
      ...(avgMinutes ? { episodeMinutes: avgMinutes } : {}),
      ...(tags.length ? { tags } : {}),
      ...(language ? { language } : {}),
      ...(Object.keys(details).length ? { details } : {}),
    },
  };
  return { result, warnings };
}

export const podcastRssImporter: UrlImporter = {
  source: "podcast_rss",
  hosts: IMPORT_HOSTS.podcast_rss,
  fetchHosts: ["d3ctxlq1ktw2nl.cloudfront.net", "rss.art19.com", "feeds.megaphone.fm"],
  mediaTypes: ["podcast"],
  parse(url) {
    const path = url.pathname + url.search;
    if (!path || path === "/") return null;
    const rawId = `${url.hostname.toLowerCase()}${path}`.replace(/\/+$/, "");
    return {
      sourceId: rawId.slice(0, 180),
      canonicalUrl: `https://${url.hostname.toLowerCase()}${path}`,
    };
  },
  async fetch(parsed) {
    const { text: xml } = await safeFetchText(parsed.canonicalUrl, {
      allowedHosts: [
        ...IMPORT_HOSTS.podcast_rss,
        "d3ctxlq1ktw2nl.cloudfront.net",
      ],
      accept: "xml",
      maxBytes: 5 * 1024 * 1024,
    });
    return parsePodcastRssXml(xml, parsed.sourceId, parsed.canonicalUrl);
  },
};
