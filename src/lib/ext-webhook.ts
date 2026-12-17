import type { MediaType } from "@/db/schema";

export const WEBHOOK_TOOLS = [
  "extension",
  "mpv",
  "asbplayer",
  "ttsu",
  "mokuro",
  "yomitan",
  "custom",
] as const;
export type WebhookTool = (typeof WEBHOOK_TOOLS)[number];

const TOOL_LABELS: Record<WebhookTool, string> = {
  extension: "Browser Extension",
  mpv: "mpv",
  asbplayer: "asbplayer",
  ttsu: "Ttsu Reader",
  mokuro: "Mokuro",
  yomitan: "Yomitan",
  custom: "Webhook",
};

/**
 * Strips common fansub group tags, video resolution/codec tags, file extensions,
 * and streaming/reader site suffixes so raw tab titles or filenames match clean titles.
 */
export function cleanMediaTitle(raw: string): string {
  let s = raw.trim();
  if (!s) return "";

  // Video file extension
  s = s.replace(/\.(?:mkv|mp4|webm|avi|m4v|ts|mov|flv|epub|cbz|cbr|pdf|html?)$/i, "");
  // Leading fansub tags like "[SubsPlease] Title" or "(RAW) Title"
  s = s.replace(/^(?:\[[^\]]{1,40}\]|\([^)]{1,40}\))\s*/g, "");
  // Trailing technical tags like "(1080p)" or "[ABC12345]"
  for (let i = 0; i < 4; i++) {
    s = s.replace(/\s*(?:\[[^\]]{1,40}\]|\([^)]*(?:1080p|720p|480p|2160p|HEVC|x264|x265|WEBRip|BluRay|BD|BDRip|AAC|FLAC)[^)]*\))$/i, "");
  }
  // Known site title wrappers/suffixes
  s = s
    .replace(/\s*[-|｜–—]\s*(?:YouTube|Crunchyroll|Netflix|ABEMA|HIDIVE|DMM TV|ッツ Ebook Reader|Ttsu Ebook Reader|MangaDex|カクヨム|小説家になろう)\s*$/i, "")
    .replace(/^(?:Netflix|Crunchyroll|YouTube)\s*[-|｜:]\s*/i, "");

  // Normalize underscores used in filenames
  if (!s.includes(" ") && s.includes("_")) {
    s = s.replace(/_/g, " ");
  }

  return s.replace(/\s+/g, " ").trim().slice(0, 200);
}

export function inferMediaTypeFromTool(tool: WebhookTool, url?: string | null): MediaType {
  if (url) {
    try {
      const host = new URL(url).hostname.toLowerCase();
      if (host.includes("youtube.com") || host === "youtu.be") return "youtube";
      if (host.includes("spotify.com") || host.includes("podcasts.apple.com")) return "podcast";
      if (
        host.includes("netflix.com") ||
        host.includes("crunchyroll.com") ||
        host.includes("abema.tv") ||
        host.includes("hidive.com") ||
        host.includes("anilist.co")
      ) {
        return "anime";
      }
      if (host.includes("reader.ttsu.app") || host.includes("aozora.gr.jp") || host.includes("bookmeter.com")) {
        return "book";
      }
      if (host.includes("syosetu.com") || host.includes("kakuyomu.jp") || host.includes("pixiv.net")) {
        return "light_novel";
      }
      if (
        host.includes("mangadex.org") ||
        host.includes("bookwalker.jp") ||
        host.includes("cmoa.jp") ||
        host.includes("shonenjumpplus.com") ||
        host.includes("comic-walker.com")
      ) {
        return "manga";
      }
    } catch {
      /* ignore invalid URL */
    }
  }

  switch (tool) {
    case "mpv":
    case "asbplayer":
      return "anime";
    case "ttsu":
      return "book";
    case "mokuro":
      return "manga";
    case "yomitan":
      return "other_reading";
    default:
      return "other_reading";
  }
}

export function formatWebhookNotes(opts: {
  tool: WebhookTool;
  lookups?: number | null;
  durationSeconds: number;
  notes?: string | null;
}): string {
  const parts: string[] = [];
  const custom = opts.notes?.trim();
  if (custom) parts.push(custom);
  parts.push(`Auto-tracked via ${TOOL_LABELS[opts.tool]}`);
  if (typeof opts.lookups === "number" && opts.lookups > 0) {
    const mins = Math.max(1, opts.durationSeconds / 60);
    const rate = (opts.lookups / mins).toFixed(1);
    parts.push(`${opts.lookups} ${opts.lookups === 1 ? "lookup" : "lookups"} (${rate}/min)`);
  }
  return parts.join(" · ").slice(0, 5000);
}

const TOOL_PART = /^Auto-tracked via (.+)$/;
const LOOKUPS_PART = /^(\d+) lookups? \(\d+(?:\.\d+)?\/min\)$/;

function parseWebhookNotes(notes: string | null) {
  if (!notes) return null;
  let tool: WebhookTool | null = null;
  let lookups = 0;
  const custom: string[] = [];
  for (const part of notes.split(" · ")) {
    const t = TOOL_PART.exec(part);
    const label = t?.[1];
    const found = label ? (Object.keys(TOOL_LABELS) as WebhookTool[]).find((k) => TOOL_LABELS[k] === label) : undefined;
    if (found && !tool) tool = found;
    else if (tool && LOOKUPS_PART.test(part)) lookups = Number(LOOKUPS_PART.exec(part)![1]);
    else custom.push(part);
  }
  return tool ? { tool, lookups, custom: custom.join(" · ") } : null;
}

/**
 * The notes of two back-to-back auto-tracked sessions joined into one, lookups added up,
 * or null when they can't be one session: another tool, or notes someone wrote.
 */
export function mergeWebhookNotes(a: string | null, b: string | null, totalSeconds: number): string | null {
  const pa = parseWebhookNotes(a);
  const pb = parseWebhookNotes(b);
  if (!pa || !pb || pa.tool !== pb.tool || pa.custom !== pb.custom) return null;
  return formatWebhookNotes({ tool: pa.tool, lookups: pa.lookups + pb.lookups, durationSeconds: totalSeconds, notes: pa.custom });
}

/** The note as the feed shows it: without the line that only says which tool logged it. */
export function feedNote(notes: string | null): string | null {
  if (!notes) return null;
  const rest = notes.split(" · ").filter((part) => !/^Auto-tracked via /.test(part));
  return rest.join(" · ").trim() || null;
}

function normalizeForMatch(raw: string): string {
  return cleanMediaTitle(raw)
    .replace(/\s*[-–—]\s*(?:ep(?:isode)?\.?\s*)?\d+\s*$/i, "")
    .replace(/[\s\-_:：・!！?？「」『』()（）]+/g, "")
    .toLowerCase();
}

export function matchLibraryByTitle(
  rawTitle: string,
  library: readonly { mediaItemId: string; title: string; titleNative: string | null }[],
): string | null {
  const cleaned = cleanMediaTitle(rawTitle).toLowerCase();
  if (!cleaned) return null;

  for (const item of library) {
    if (item.title.trim().toLowerCase() === cleaned) return item.mediaItemId;
    if (item.titleNative && item.titleNative.trim().toLowerCase() === cleaned) return item.mediaItemId;
  }

  const norm = normalizeForMatch(rawTitle);
  if (norm.length < 3) return null;
  const normMatches = library.filter(
    (item) =>
      normalizeForMatch(item.title) === norm ||
      (item.titleNative != null && normalizeForMatch(item.titleNative) === norm),
  );
  return normMatches.length === 1 ? normMatches[0].mediaItemId : null;
}
