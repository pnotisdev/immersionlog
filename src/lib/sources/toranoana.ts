import "server-only";
import type { MediaType } from "@/db/schema";
import { markAdultCover } from "@/lib/adult-cover";
import { IMPORT_HOSTS } from "./hosts";
import { absUrl, firstInt, loadHtml, og, stripSiteSuffix, text, uniq } from "./html";
import { safeFetchText } from "./http";
import { cleanDescription, ImportError, type ImportResult, type SearchResult, type UrlImporter, yearFrom } from "./types";

const ITEM_PATH_RE = /^\/(tora|joshi)\/ec\/item\/([A-Za-z0-9_-]{4,24})(?:\/|$)/i;
const COVER_HOSTS = ["ecdnimg.toranoana.jp", "ecs.toranoana.jp"];
const TITLE_SUFFIXES = [/\s*[-–—|｜]\s*とらのあな.*$/i, /\s*\[[^\]]*とらのあな[^\]]*\]$/i];

function extractPageCount(raw: string | undefined): number | null {
  if (!raw) return null;
  const m = /(\d[\d,]*)\s*[pPページ]/.exec(raw);
  if (m) return firstInt(m[1]);
  return null;
}

function inferToranoanaType(genre: string | null, title: string, hintType?: MediaType): MediaType {
  if (hintType && ["manga", "light_novel", "book", "visual_novel", "drama_cd", "game"].includes(hintType)) {
    return hintType;
  }
  const combined = `${genre ?? ""} ${title}`;
  if (/ノベルゲーム|美少女ゲーム|ビジュアルノベル/i.test(combined)) return "visual_novel";
  if (/ゲーム/i.test(combined)) return "game";
  if (/ドラマcd|ボイス|音声/i.test(combined)) return "drama_cd";
  if (/小説|ライトノベル/i.test(combined)) return "light_novel";
  return "manga";
}

export function parseToranoanaHtml(
  html: string,
  itemId: string,
  canonicalUrl: string,
  hintType?: MediaType,
): ImportResult {
  const $ = loadHtml(html);
  const warnings: string[] = [];

  const title =
    text($("h1.product-detail-title, .product-info h1, h1")) ||
    stripSiteSuffix(og($, "og:title"), TITLE_SUFFIXES) ||
    stripSiteSuffix($("title").text(), TITLE_SUFFIXES);
  if (!title) throw new ImportError("no_title", itemId);

  const specs = new Map<string, string>();
  $("table.product-detail-spec tr, .product-spec-table tr, table tr").each((_, tr) => {
    const label = $(tr).find("th").first().text().replace(/\s+/g, " ").trim();
    const val = $(tr).find("td").first().text().replace(/\s+/g, " ").trim();
    if (label && val && !specs.has(label)) specs.set(label, val);
  });

  const circle = specs.get("サークル名") ?? specs.get("サークル") ?? null;
  const author = specs.get("作家") ?? specs.get("作家名") ?? specs.get("著者") ?? null;
  const genre = specs.get("ジャンル") ?? specs.get("ジャンル/サブジャンル") ?? null;
  const sizeSpec = specs.get("種別/サイズ") ?? specs.get("ページ数") ?? specs.get("仕様") ?? undefined;
  const pages = extractPageCount(sizeSpec) ?? firstInt(specs.get("ページ数"));
  const year = yearFrom(specs.get("発行日") ?? specs.get("発売日") ?? null);

  const adultSignal = `${specs.get("対象年齢") ?? ""} ${specs.get("区分") ?? ""} ${$(".product-detail-age, .mk-adult, .badge-r18").text()}`;
  const isAdult = /18禁|成年向け|R18|R-18|女性向け同人誌\(成年\)/i.test(adultSignal);

  const tags = uniq(
    $(".product-detail-tags a, .tag-item a, a[href*='tag']")
      .map((_, a) => $(a).text())
      .get(),
  ).slice(0, 8);

  const rawCover =
    og($, "og:image") ??
    $(".product-detail-image img, .main-image img").attr("src") ??
    null;
  let coverUrl = absUrl(rawCover, canonicalUrl);
  if (coverUrl && !COVER_HOSTS.includes(new URL(coverUrl).hostname)) {
    coverUrl = null;
    warnings.push("The cover image is on an unexpected host, so it wasn't imported.");
  }
  if (isAdult) coverUrl = markAdultCover(coverUrl);

  const description =
    text($(".product-detail-comment, .item-comment, #product-description")) ||
    og($, "og:description");

  const details: Record<string, string> = {};
  if (circle) details.Circle = circle;
  if (author) details.Author = author;
  if (genre) details.Genre = genre;
  if (pages) details["Page count"] = String(pages);
  if (tags.length) details.Tags = tags.slice(0, 5).join(", ");

  const mediaType = inferToranoanaType(genre, title, hintType);
  const result: SearchResult = {
    source: "toranoana",
    sourceId: itemId,
    mediaType,
    title,
    titleNative: title,
    coverUrl,
    bannerUrl: null,
    year,
    description: cleanDescription(description),
    externalUrl: canonicalUrl,
    totalAmount: pages && (mediaType === "manga" || mediaType === "book" || mediaType === "light_novel") ? pages : null,
    totalUnit: pages && (mediaType === "manga" || mediaType === "book" || mediaType === "light_novel") ? "pages" : null,
    metadata: {
      language: "ja",
      ...(tags.length ? { tags } : {}),
      ...(isAdult ? { adult: true } : {}),
      ...(Object.keys(details).length ? { details } : {}),
    },
  };
  return { result, warnings };
}

export const toranoanaImporter: UrlImporter = {
  source: "toranoana",
  hosts: IMPORT_HOSTS.toranoana,
  mediaTypes: ["manga", "light_novel", "book", "visual_novel", "drama_cd", "game"],
  parse(url) {
    const m = ITEM_PATH_RE.exec(url.pathname);
    if (!m) return null;
    const branch = m[1].toLowerCase();
    const id = m[2];
    return {
      sourceId: id,
      canonicalUrl: `https://ecs.toranoana.jp/${branch}/ec/item/${id}/`,
    };
  },
  async fetch(parsed, { hintType }) {
    const { text: html } = await safeFetchText(parsed.canonicalUrl, {
      allowedHosts: IMPORT_HOSTS.toranoana,
      headers: { Cookie: "adflg=0" },
    });
    return parseToranoanaHtml(html, parsed.sourceId, parsed.canonicalUrl, hintType);
  },
};
