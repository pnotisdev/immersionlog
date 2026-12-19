/*
 * YouTube video links (watch, youtu.be, shorts, live, embed). Official endpoints only:
 * oEmbed (no key) gives title, channel and thumbnail; with YOUTUBE_API_KEY set, the Data
 * API's videos.list adds length, publish date and description. The watch page itself is
 * never fetched (consent walls, and YouTube's terms prefer the API).
 */
import "server-only";
import type { MediaType } from "@/db/schema";
import { IMPORT_HOSTS } from "./hosts";
import { safeFetchJson, safeFetchText } from "./http";
import { cleanDescription, type ImportResult, ImportError, type ParsedImportUrl, type SearchResponse, type SearchResult, type UrlImporter, yearFrom } from "./types";

const OEMBED_HOSTS = ["www.youtube.com"] as const;
const API_HOSTS = ["www.googleapis.com"] as const;
const COVER_HOSTS = ["i.ytimg.com"];

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const PLAYLIST_ID = /^[A-Za-z0-9_-]{10,64}$/;
const CHANNEL_ID = /^UC[A-Za-z0-9_-]{20,30}$/;
const HANDLE_RE = /^[A-Za-z0-9._-]{2,64}$/;

/** Pure: video, playlist, or channel id for supported YouTube URL shapes. */
export function parseYouTubeUrl(url: URL): ParsedImportUrl | null {
  const host = url.hostname.toLowerCase();
  if (url.pathname === "/playlist" && host !== "youtu.be") {
    const listId = url.searchParams.get("list");
    if (!listId || !PLAYLIST_ID.test(listId)) return null;
    return { sourceId: `playlist:${listId}`, canonicalUrl: `https://www.youtube.com/playlist?list=${listId}` };
  }
  if (host !== "youtu.be") {
    const ch = /^\/channel\/(UC[A-Za-z0-9_-]{20,30})(?:\/|$)/.exec(url.pathname);
    if (ch) {
      return { sourceId: `channel:${ch[1]}`, canonicalUrl: `https://www.youtube.com/channel/${ch[1]}` };
    }
    const handle = /^\/@([A-Za-z0-9._-]{2,64})(?:\/|$)/.exec(url.pathname);
    if (handle) {
      return { sourceId: `handle:${handle[1].toLowerCase()}`, canonicalUrl: `https://www.youtube.com/@${handle[1]}` };
    }
  }
  let id: string | null = null;
  if (host === "youtu.be") {
    id = url.pathname.split("/")[1] ?? null;
  } else if (url.pathname === "/watch") {
    id = url.searchParams.get("v");
  } else {
    const m = /^\/(?:shorts|live|embed|v)\/([^/?#]+)/.exec(url.pathname);
    id = m?.[1] ?? null;
  }
  if (!id || !VIDEO_ID.test(id)) return null;
  return { sourceId: id, canonicalUrl: `https://www.youtube.com/watch?v=${id}` };
}

/** PT1H2M3S / P1DT2H → seconds. Live streams report P0D → null. */
export function parseYouTubeDuration(iso: string | null | undefined): number | null {
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(iso ?? "");
  if (!m) return null;
  const s = Number(m[1] ?? 0) * 86400 + Number(m[2] ?? 0) * 3600 + Number(m[3] ?? 0) * 60 + Number(m[4] ?? 0);
  return s > 0 ? s : null;
}

function formatLength(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`;
}

function allowedCover(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    return COVER_HOSTS.includes(new URL(url).hostname) ? url : null;
  } catch {
    return null;
  }
}

/** A YouTube link logged as a podcast stays a podcast; everything else is a video. */
function typeFor(hintType?: MediaType): MediaType {
  return hintType === "podcast" ? "podcast" : "youtube";
}

interface OEmbed {
  title?: string;
  author_name?: string;
  author_url?: string;
  thumbnail_url?: string;
}

export function extractChannelMetaFromUrl(authorUrl: string | undefined): { channelUrl?: string; channelId?: string; channelHandle?: string } {
  if (!authorUrl) return {};
  try {
    const u = new URL(authorUrl);
    if (!u.hostname.toLowerCase().endsWith("youtube.com")) return {};
    const ch = /^\/channel\/(UC[A-Za-z0-9_-]{20,30})(?:\/|$)/.exec(u.pathname);
    if (ch) return { channelUrl: `https://www.youtube.com/channel/${ch[1]}`, channelId: ch[1] };
    const handle = /^\/@([A-Za-z0-9._-]{2,64})(?:\/|$)/.exec(u.pathname);
    if (handle) return { channelUrl: `https://www.youtube.com/@${handle[1]}`, channelHandle: handle[1].toLowerCase() };
    return { channelUrl: u.toString() };
  } catch {
    return {};
  }
}

export function fromOEmbed(o: OEmbed, parsed: ParsedImportUrl, hintType?: MediaType): ImportResult {
  const title = o.title?.trim();
  if (!title) throw new ImportError("no_title", parsed.sourceId);
  const details: Record<string, string> = {};
  if (o.author_name) details.Channel = o.author_name;
  const chMeta = extractChannelMetaFromUrl(o.author_url);
  return {
    result: {
      source: "youtube",
      sourceId: parsed.sourceId,
      mediaType: typeFor(hintType),
      title,
      titleNative: null,
      coverUrl: allowedCover(o.thumbnail_url),
      bannerUrl: null,
      year: null,
      description: null,
      externalUrl: parsed.canonicalUrl,
      totalAmount: null,
      totalUnit: null,
      metadata: {
        details,
        ...(o.author_name ? { channel: o.author_name } : {}),
        ...chMeta,
      },
    },
    warnings: [],
  };
}

type Thumb = { url?: string; width?: number };
interface ApiVideo {
  id?: string;
  snippet?: {
    title?: string;
    description?: string;
    defaultAudioLanguage?: string;
    liveBroadcastContent?: string;
    channelTitle?: string;
    channelId?: string;
    publishedAt?: string;
    thumbnails?: Partial<Record<"default" | "medium" | "high" | "standard" | "maxres", Thumb>>;
  };
  contentDetails?: { duration?: string; caption?: string };
}

interface ApiPlaylist {
  snippet?: {
    title?: string;
    description?: string;
    channelTitle?: string;
    channelId?: string;
    publishedAt?: string;
    thumbnails?: Partial<Record<"default" | "medium" | "high" | "standard" | "maxres", Thumb>>;
  };
  contentDetails?: { itemCount?: number };
}

export function fromApi(v: ApiVideo, parsed: ParsedImportUrl, hintType?: MediaType): ImportResult {
  const sn = v.snippet ?? {};
  const title = sn.title?.trim();
  if (!title) throw new ImportError("no_title", parsed.sourceId);
  const t = sn.thumbnails ?? {};
  const live = sn.liveBroadcastContent === "live" || sn.liveBroadcastContent === "upcoming";
  const lengthSeconds = live ? null : parseYouTubeDuration(v.contentDetails?.duration);

  const details: Record<string, string> = {};
  if (sn.channelTitle) details.Channel = sn.channelTitle;
  if (sn.publishedAt) details.Published = sn.publishedAt.slice(0, 10);
  if (lengthSeconds) details.Length = formatLength(lengthSeconds);

  return {
    result: {
      source: "youtube",
      sourceId: parsed.sourceId,
      mediaType: typeFor(hintType),
      title,
      titleNative: null,
      coverUrl: allowedCover(t.high?.url ?? t.medium?.url ?? t.default?.url),
      // Only the full-size frame is sharp enough for a media page header.
      bannerUrl: allowedCover(t.maxres?.url),
      year: yearFrom(sn.publishedAt),
      description: cleanDescription(sn.description),
      externalUrl: parsed.canonicalUrl,
      totalAmount: null,
      totalUnit: null,
      metadata: {
        details,
        ...(sn.channelTitle ? { channel: sn.channelTitle } : {}),
        ...(sn.channelId ? { channelId: sn.channelId } : {}),
        ...(lengthSeconds ? { lengthSeconds } : {}),
        ...(sn.defaultAudioLanguage ? { audioLanguage: sn.defaultAudioLanguage } : {}),
        ...(v.contentDetails?.caption ? { hasCaptions: v.contentDetails.caption === "true" } : {}),
        ...(sn.liveBroadcastContent ? { broadcast: sn.liveBroadcastContent } : {}),
      },
    },
    warnings: [],
  };
}

export function fromPlaylistApi(p: ApiPlaylist, parsed: ParsedImportUrl, hintType?: MediaType): ImportResult {
  const sn = p.snippet ?? {};
  const title = sn.title?.trim();
  if (!title) throw new ImportError("no_title", parsed.sourceId);
  const t = sn.thumbnails ?? {};
  const itemCount = p.contentDetails?.itemCount;
  const videos = itemCount && itemCount > 0 ? itemCount : null;

  const details: Record<string, string> = {};
  if (sn.channelTitle) details.Channel = sn.channelTitle;
  if (videos) details.Videos = String(videos);
  if (sn.publishedAt) details.Published = sn.publishedAt.slice(0, 10);

  return {
    result: {
      source: "youtube",
      sourceId: parsed.sourceId,
      mediaType: typeFor(hintType),
      title,
      titleNative: null,
      coverUrl: allowedCover(t.high?.url ?? t.medium?.url ?? t.default?.url),
      bannerUrl: allowedCover(t.maxres?.url),
      year: yearFrom(sn.publishedAt),
      description: cleanDescription(sn.description),
      externalUrl: parsed.canonicalUrl,
      totalAmount: videos,
      totalUnit: videos ? "episodes" : null,
      metadata: {
        details,
        ...(sn.channelTitle ? { channel: sn.channelTitle } : {}),
        ...(sn.channelId ? { channelId: sn.channelId } : {}),
        playlistId: parsed.sourceId.replace(/^playlist:/, ""),
      },
    },
    warnings: [],
  };
}

async function fetchViaApi(parsed: ParsedImportUrl, key: string, hintType?: MediaType): Promise<ImportResult> {
  const url = new URL("https://www.googleapis.com/youtube/v3/videos");
  url.searchParams.set("part", "snippet,contentDetails");
  url.searchParams.set("id", parsed.sourceId);
  url.searchParams.set("key", key);
  const json = await safeFetchJson<{ items?: ApiVideo[] }>(url, { allowedHosts: API_HOSTS });
  const video = json.items?.[0];
  if (!video) throw new ImportError("not_found", parsed.sourceId);
  return fromApi(video, parsed, hintType);
}

async function fetchPlaylistViaApi(listId: string, parsed: ParsedImportUrl, key: string, hintType?: MediaType): Promise<ImportResult> {
  const url = new URL("https://www.googleapis.com/youtube/v3/playlists");
  url.searchParams.set("part", "snippet,contentDetails");
  url.searchParams.set("id", listId);
  url.searchParams.set("key", key);
  const json = await safeFetchJson<{ items?: ApiPlaylist[] }>(url, { allowedHosts: API_HOSTS });
  const playlist = json.items?.[0];
  if (!playlist) throw new ImportError("not_found", parsed.sourceId);
  return fromPlaylistApi(playlist, parsed, hintType);
}

function decodeXml(raw: string): string {
  return raw
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .trim();
}

export function fromChannelAtom(xml: string, parsed: ParsedImportUrl, hintType?: MediaType): ImportResult {
  const channelId = parsed.sourceId.replace(/^channel:/, "");
  const titleMatch = /<feed[\s\S]*?<title>([^<]+)<\/title>/.exec(xml);
  const title = titleMatch ? decodeXml(titleMatch[1]) : "";
  if (!title) throw new ImportError("not_found", parsed.sourceId);
  const thumbMatch = /<media:thumbnail[^>]+url="([^"]+)"/.exec(xml);
  const descMatch = /<media:description>([\s\S]*?)<\/media:description>/.exec(xml);
  const cover = allowedCover(thumbMatch?.[1] ? decodeXml(thumbMatch[1]) : null);
  return {
    result: {
      source: "youtube",
      sourceId: parsed.sourceId,
      mediaType: typeFor(hintType),
      title,
      titleNative: null,
      coverUrl: cover,
      bannerUrl: null,
      year: null,
      description: cleanDescription(descMatch ? decodeXml(descMatch[1]) : null),
      externalUrl: parsed.canonicalUrl,
      totalAmount: null,
      totalUnit: null,
      metadata: {
        details: { Channel: title },
        channel: title,
        channelId,
        channelUrl: parsed.canonicalUrl,
      },
    },
    warnings: [],
  };
}

interface ApiChannel {
  id?: string;
  snippet?: {
    title?: string;
    description?: string;
    customUrl?: string;
    publishedAt?: string;
    thumbnails?: Partial<Record<"default" | "medium" | "high", Thumb>>;
  };
}

async function fetchChannelViaApi(parsed: ParsedImportUrl, key: string, hintType?: MediaType): Promise<ImportResult> {
  const url = new URL("https://www.googleapis.com/youtube/v3/channels");
  url.searchParams.set("part", "snippet");
  if (parsed.sourceId.startsWith("channel:")) {
    url.searchParams.set("id", parsed.sourceId.slice(8));
  } else {
    url.searchParams.set("forHandle", parsed.sourceId.slice(7));
  }
  url.searchParams.set("key", key);
  const json = await safeFetchJson<{ items?: ApiChannel[] }>(url, { allowedHosts: API_HOSTS });
  const ch = json.items?.[0];
  const sn = ch?.snippet;
  const title = sn?.title?.trim();
  if (!ch?.id || !title) throw new ImportError("not_found", parsed.sourceId);
  const canonicalId = `channel:${ch.id}`;
  const channelUrl = `https://www.youtube.com/channel/${ch.id}`;
  const thumb = sn?.thumbnails?.high?.url ?? sn?.thumbnails?.medium?.url ?? sn?.thumbnails?.default?.url ?? null;
  const details: Record<string, string> = { Channel: title };
  if (sn?.customUrl) details.Handle = sn.customUrl;
  return {
    result: {
      source: "youtube",
      sourceId: canonicalId,
      mediaType: typeFor(hintType),
      title,
      titleNative: null,
      coverUrl: thumb && thumb.startsWith("https://") ? thumb : null,
      bannerUrl: null,
      year: yearFrom(sn?.publishedAt),
      description: cleanDescription(sn?.description),
      externalUrl: channelUrl,
      totalAmount: null,
      totalUnit: null,
      metadata: {
        details,
        channel: title,
        channelId: ch.id,
        channelUrl,
      },
    },
    warnings: [],
  };
}

async function fetchChannelViaAtom(channelId: string, parsed: ParsedImportUrl, hintType?: MediaType): Promise<ImportResult> {
  const url = new URL("https://www.youtube.com/feeds/videos.xml");
  url.searchParams.set("channel_id", channelId);
  const res = await safeFetchText(url, { allowedHosts: OEMBED_HOSTS, accept: "xml" });
  return fromChannelAtom(res.text, parsed, hintType);
}

async function fetchViaOEmbed(parsed: ParsedImportUrl, hintType?: MediaType): Promise<ImportResult> {
  const url = new URL("https://www.youtube.com/oembed");
  url.searchParams.set("url", parsed.canonicalUrl);
  url.searchParams.set("format", "json");
  try {
    return fromOEmbed(await safeFetchJson<OEmbed>(url, { allowedHosts: OEMBED_HOSTS }), parsed, hintType);
  } catch (err) {
    // oEmbed answers 401 for private videos and ones with embedding turned off.
    if (err instanceof ImportError && err.code === "upstream_status" && (err.detail === 401 || err.detail === 403)) {
      throw new ImportError("not_found", parsed.sourceId, "That video is private, or its owner doesn't allow it to be shared.");
    }
    // …and 400/404 for ids that don't exist.
    if (err instanceof ImportError && err.code === "upstream_status" && err.detail === 400) {
      throw new ImportError("not_found", parsed.sourceId);
    }
    throw err;
  }
}

export async function searchYouTube(q: string): Promise<SearchResponse> {
  const key = process.env.YOUTUBE_API_KEY;
  if (!key) {
    return {
      results: [],
      warning: "YouTube search requires YOUTUBE_API_KEY in .env.local. You can still paste any YouTube video or playlist link under Paste a link.",
    };
  }
  const searchUrl = new URL("https://www.googleapis.com/youtube/v3/search");
  searchUrl.searchParams.set("part", "snippet");
  searchUrl.searchParams.set("type", "video");
  searchUrl.searchParams.set("maxResults", "10");
  searchUrl.searchParams.set("q", q);
  searchUrl.searchParams.set("key", key);
  const searchJson = await safeFetchJson<{ items?: { id?: { videoId?: string } }[] }>(searchUrl, { allowedHosts: API_HOSTS });
  const ids = (searchJson.items ?? [])
    .map((item) => item.id?.videoId)
    .filter((id): id is string => Boolean(id && VIDEO_ID.test(id)));
  if (ids.length === 0) return { results: [] };

  return { results: await fetchVideoBatch(ids, key) };
}

export async function fetchVideoBatch(ids: string[], key: string): Promise<SearchResult[]> {
  if (!ids.length || ids.length > 50 || !ids.every(id => VIDEO_ID.test(id))) throw new Error("Invalid video batch");
  const videosUrl = new URL("https://www.googleapis.com/youtube/v3/videos");
  videosUrl.searchParams.set("part", "snippet,contentDetails");
  videosUrl.searchParams.set("id", ids.join(","));
  videosUrl.searchParams.set("key", key);
  const videosJson = await safeFetchJson<{ items?: ApiVideo[] }>(videosUrl, { allowedHosts: API_HOSTS });

  const results: SearchResult[] = [];
  for (const v of videosJson.items ?? []) {
    if (!v.id || !VIDEO_ID.test(v.id)) continue;
    try {
      results.push(fromApi(v, { sourceId: v.id, canonicalUrl: `https://www.youtube.com/watch?v=${v.id}` }).result);
    } catch {
      /* skip items without usable title */
    }
  }
  return results;
}

export async function getYouTube(sourceId: string, hintType?: MediaType): Promise<SearchResult | null> {
  let parsed: ParsedImportUrl | null = null;
  if (VIDEO_ID.test(sourceId)) {
    parsed = { sourceId, canonicalUrl: `https://www.youtube.com/watch?v=${sourceId}` };
  } else if (sourceId.startsWith("playlist:") && PLAYLIST_ID.test(sourceId.slice(9))) {
    const listId = sourceId.slice(9);
    parsed = { sourceId, canonicalUrl: `https://www.youtube.com/playlist?list=${listId}` };
  } else if (sourceId.startsWith("channel:") && CHANNEL_ID.test(sourceId.slice(8))) {
    const chId = sourceId.slice(8);
    parsed = { sourceId, canonicalUrl: `https://www.youtube.com/channel/${chId}` };
  } else if (sourceId.startsWith("handle:") && HANDLE_RE.test(sourceId.slice(7))) {
    const h = sourceId.slice(7);
    parsed = { sourceId, canonicalUrl: `https://www.youtube.com/@${h}` };
  }
  if (!parsed) return null;
  try {
    return (await youtubeImporter.fetch(parsed, { hintType })).result;
  } catch (err) {
    if (err instanceof ImportError && err.code === "not_found") return null;
    throw err;
  }
}

export const youtubeImporter: UrlImporter = {
  source: "youtube",
  hosts: IMPORT_HOSTS.youtube,
  fetchHosts: [...OEMBED_HOSTS, ...API_HOSTS],
  mediaTypes: ["youtube", "podcast"],
  parse: parseYouTubeUrl,
  async fetch(parsed, options) {
    const key = process.env.YOUTUBE_API_KEY;
    const isPlaylist = parsed.sourceId.startsWith("playlist:");
    const isChannel = parsed.sourceId.startsWith("channel:");
    const isHandle = parsed.sourceId.startsWith("handle:");
    if (key) {
      try {
        if (isChannel || isHandle) {
          return await fetchChannelViaApi(parsed, key, options.hintType);
        }
        if (isPlaylist) {
          return await fetchPlaylistViaApi(parsed.sourceId.slice(9), parsed, key, options.hintType);
        }
        return await fetchViaApi(parsed, key, options.hintType);
      } catch (err) {
        // A bad/exhausted key shouldn't break imports: oEmbed / Atom still has the basics.
        if (err instanceof ImportError && err.code === "not_found") throw err;
        console.warn("[import] youtube API failed, using oEmbed/Atom:", err instanceof ImportError ? `${err.code} (${err.detail})` : err);
      }
    }
    if (isChannel) {
      return fetchChannelViaAtom(parsed.sourceId.slice(8), parsed, options.hintType);
    }
    if (isHandle) {
      throw new ImportError("not_found", parsed.sourceId, "Use a video URL or /channel/UC… URL when YOUTUBE_API_KEY isn't set.");
    }
    return fetchViaOEmbed(parsed, options.hintType);
  },
};
