import "server-only";
import type { MediaType } from "@/db/schema";
import { markAdultCover } from "@/lib/adult-cover";
import { IMPORT_HOSTS } from "./hosts";
import { absUrl, loadHtml, normalizeDigits, stripSiteSuffix, text, uniq } from "./html";
import { safeFetchText } from "./http";
import { cleanDescription, ImportError, type ImportResult, type SearchResult, type UrlImporter, yearFrom } from "./types";

const COVER_HOSTS = ["pics.dmm.co.jp", "img.dlsite.jp", "erogamescape.dyndns.org"];
const TITLE_SUFFIXES = [/\s*[-–—|｜]\s*Erogamescape.*$/i, /\s*-\s*エロゲー批評空間.*$/i];

/** Parses "30時間", "12時間30分", or "45時間0分" into minutes. */
export function parsePlaytimeMinutes(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const s = normalizeDigits(raw);
  const hm = /(\d+(?:\.\d+)?)\s*時間(?:\s*(\d+)\s*分)?/.exec(s);
  if (hm) {
    const mins = Math.round(Number(hm[1]) * 60 + (hm[2] ? Number(hm[2]) : 0));
    return mins > 0 ? mins : null;
  }
  const mm = /(\d+)\s*分/.exec(s);
  if (mm) {
    const mins = Number(mm[1]);
    return mins > 0 ? mins : null;
  }
  return null;
}

export function parseErogamescapeHtml(
  html: string,
  gameId: string,
  canonicalUrl: string,
  hintType?: MediaType,
): ImportResult {
  const $ = loadHtml(html);
  const warnings: string[] = [];

  const title =
    text($("#game_title a, #game_title")) ||
    text($("h2").first()) ||
    stripSiteSuffix($("title").text(), TITLE_SUFFIXES);
  if (!title) throw new ImportError("no_title", gameId);

  const brand = text($("#brand a, #brand")) || null;
  const sellday = text($("#sellday a, #sellday")) || null;
  const year = yearFrom(sellday);
  const isAdult = Boolean($("#erogame").text().trim()) || /18禁/.test($("body").text());

  const statsMap = new Map<string, string>();
  $("table tr").each((_, tr) => {
    const label = $(tr).find("th").first().text().replace(/\s+/g, " ").trim();
    const val = $(tr).find("td").first().text().replace(/\s+/g, " ").trim();
    if (label && val && !statsMap.has(label)) statsMap.set(label, val);
  });

  const medianScore = statsMap.get("中央値") ?? (text($("#median td").first()) || null);
  const voteCount = statsMap.get("データ数") ?? (text($("#count td").first()) || null);
  const playtimeRaw =
    statsMap.get("プレイ時間中央値") ??
    (text($("#playtime_median, #median_play_time")) || null);
  const lengthMinutes = parsePlaytimeMinutes(playtimeRaw);

  const crossLinks: Record<string, string> = {};
  $("a[href]").each((_, el) => {
    const href = $(el).attr("href") ?? "";
    if (!crossLinks.vndb && /^https?:\/\/(?:www\.)?vndb\.org\/v\d+/i.test(href)) {
      crossLinks.vndb = href.replace(/^http:/, "https:");
    } else if (!crossLinks.dlsite && /^https?:\/\/(?:www\.)?dlsite\.com\//i.test(href)) {
      crossLinks.dlsite = href.replace(/^http:/, "https:");
    } else if (!crossLinks.dmm && /^https?:\/\/dlsoft\.dmm\.co(?:m|\.jp)\//i.test(href)) {
      crossLinks.dmm = href.replace(/^http:/, "https:");
    }
  });

  const tags = uniq(
    $("#pov_table a, .pov_title a, a[href*='pov=']")
      .map((_, a) => $(a).text())
      .get(),
  ).slice(0, 8);

  const rawCover =
    $("#image_and_basic_infomation img, #main_image img, img[src*='dmm.co.jp'], img[src*='dlsite.jp']").first().attr("src") ??
    null;
  let coverUrl = absUrl(rawCover, canonicalUrl);
  if (coverUrl && !COVER_HOSTS.includes(new URL(coverUrl).hostname)) {
    coverUrl = null;
    warnings.push("The cover image is on an unexpected host, so it wasn't imported.");
  }
  if (isAdult) coverUrl = markAdultCover(coverUrl);

  const details: Record<string, string> = {};
  if (brand) details.Developer = brand;
  if (sellday) details["Release date"] = sellday;
  if (medianScore) details["Erogamescape median"] = `${medianScore}${voteCount ? ` (${voteCount} votes)` : ""}`;
  if (lengthMinutes) {
    const hrs = Math.round((lengthMinutes / 60) * 10) / 10;
    details["Median playtime"] = hrs >= 1 ? `${hrs} h` : `${lengthMinutes} min`;
  }
  if (tags.length) details.Tags = tags.slice(0, 5).join(", ");

  const mediaType: MediaType = hintType === "game" ? "game" : "visual_novel";
  const result: SearchResult = {
    source: "erogamescape",
    sourceId: gameId,
    mediaType,
    title,
    titleNative: title,
    coverUrl,
    bannerUrl: null,
    year,
    description: cleanDescription(text($("#introduction, .game_explanation"))),
    externalUrl: canonicalUrl,
    totalAmount: null,
    totalUnit: null,
    metadata: {
      language: "ja",
      ...(lengthMinutes ? { lengthMinutes } : {}),
      ...(tags.length ? { tags } : {}),
      ...(Object.keys(crossLinks).length ? { links: crossLinks } : {}),
      ...(isAdult ? { adult: true } : {}),
      ...(Object.keys(details).length ? { details } : {}),
    },
  };
  return { result, warnings };
}

export const erogamescapeImporter: UrlImporter = {
  source: "erogamescape",
  hosts: IMPORT_HOSTS.erogamescape,
  mediaTypes: ["visual_novel", "game"],
  parse(url) {
    if (!url.pathname.includes("game.php")) return null;
    const gameId = url.searchParams.get("game");
    if (!gameId || !/^\d{1,8}$/.test(gameId)) return null;
    return {
      sourceId: gameId,
      canonicalUrl: `https://erogamescape.dyndns.org/~ap2/ero/toukei_kaiseki/game.php?game=${gameId}`,
    };
  },
  async fetch(parsed, { hintType }) {
    const { text: html } = await safeFetchText(parsed.canonicalUrl, {
      allowedHosts: IMPORT_HOSTS.erogamescape,
    });
    return parseErogamescapeHtml(html, parsed.sourceId, parsed.canonicalUrl, hintType);
  },
};
