import "server-only";
import type { MediaType } from "@/db/schema";
import { markAdultCover } from "@/lib/adult-cover";
import { IMPORT_HOSTS } from "./hosts";
import { absUrl, firstInt, loadHtml, og, stripSiteSuffix, text, uniq } from "./html";
import { safeFetchText } from "./http";
import { cleanDescription, ImportError, type ImportResult, type SearchResult, type UrlImporter, yearFrom } from "./types";

const COVER_HOSTS = ["melonbooks.akamaized.net", "www.melonbooks.co.jp"];
const TITLE_SUFFIXES = [
  /（[^）]*）の通販・購入はメロンブックス.*$/i,
  /\s*[-–—|｜]\s*メロンブックス.*$/i,
  /\s*-\s*メロンブックス通販.*$/i,
];

function inferMelonbooksType(genre: string | null, title: string, hintType?: MediaType): MediaType {
  if (hintType && ["manga", "light_novel", "book", "visual_novel", "drama_cd", "game"].includes(hintType)) {
    return hintType;
  }
  const combined = `${genre ?? ""} ${title}`;
  if (/ノベルゲーム|アドベンチャー|美少女ゲーム|視覚小説|pcゲーム/i.test(combined)) return "visual_novel";
  if (/ゲーム/i.test(combined)) return "game";
  if (/音声|ボイス|asmr|ドラマcd|音楽cd/i.test(combined)) return "drama_cd";
  if (/小説|ライトノベル|文芸/i.test(combined)) return "light_novel";
  return "manga";
}

export function parseMelonbooksHtml(
  html: string,
  productId: string,
  canonicalUrl: string,
  hintType?: MediaType,
): ImportResult {
  const $ = loadHtml(html);
  const warnings: string[] = [];

  const title =
    text($("h1.page-header")) ||
    stripSiteSuffix(og($, "og:title"), TITLE_SUFFIXES) ||
    text($("h1")) ||
    stripSiteSuffix($("title").text(), TITLE_SUFFIXES);
  if (!title) throw new ImportError("no_title", productId);

  const specs = new Map<string, string>();
  $("table tr").each((_, tr) => {
    const label = $(tr).find("th").first().text().replace(/\s+/g, " ").trim();
    const val = $(tr).find("td").first().text().replace(/\s+/g, " ").trim();
    if (label && val && !specs.has(label)) specs.set(label, val);
  });
  $("dl").each((_, dl) => {
    $(dl)
      .find("dt")
      .each((__, dt) => {
        const label = $(dt).text().replace(/\s+/g, " ").trim();
        const val = $(dt).nextAll("dd").first().text().replace(/\s+/g, " ").trim();
        if (label && val && !specs.has(label)) specs.set(label, val);
      });
  });

  const circle = specs.get("サークル名") ?? (text($(".author-name a, .circle-name a")) || null);
  const author = specs.get("作家名") ?? specs.get("著者") ?? null;
  const genre = specs.get("ジャンル") ?? specs.get("作品種別") ?? null;
  const pages = firstInt(specs.get("ページ数") ?? specs.get("総ページ数"));
  const releaseRaw = specs.get("発行日") ?? specs.get("発売日") ?? null;
  const year = yearFrom(releaseRaw);

  const badgeText = `${specs.get("対象年齢") ?? ""} ${specs.get("作品種別") ?? ""} ${$(".age-limit, .r18, .adult-badge").text()}`;
  const isAdult = /18禁|成年向け|R18|R-18/i.test(badgeText);

  const tags = uniq(
    $(".tag-list a, .item-tags a, a[href*='tag']")
      .map((_, a) => $(a).text())
      .get(),
  ).slice(0, 8);

  const rawCover =
    og($, "og:image") ??
    $(".item-img img").attr("src") ??
    $(".product-img img").attr("src") ??
    null;
  let coverUrl = absUrl(rawCover, canonicalUrl);
  if (coverUrl && !COVER_HOSTS.includes(new URL(coverUrl).hostname)) {
    coverUrl = null;
    warnings.push("The cover image is on an unexpected host, so it wasn't imported.");
  }
  if (isAdult) coverUrl = markAdultCover(coverUrl);

  const description =
    text($(".item-detail .description, .product-comment, #description")) ||
    og($, "og:description");

  const details: Record<string, string> = {};
  if (circle) details.Circle = circle;
  if (author) details.Author = author;
  if (genre) details.Genre = genre;
  if (pages) details["Page count"] = String(pages);
  if (tags.length) details.Tags = tags.slice(0, 5).join(", ");

  const mediaType = inferMelonbooksType(genre, title, hintType);
  const result: SearchResult = {
    source: "melonbooks",
    sourceId: productId,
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

export const melonbooksImporter: UrlImporter = {
  source: "melonbooks",
  hosts: IMPORT_HOSTS.melonbooks,
  mediaTypes: ["manga", "light_novel", "book", "visual_novel", "drama_cd", "game"],
  parse(url) {
    if (!/^\/detail\/detail\.php$/i.test(url.pathname)) return null;
    const productId = url.searchParams.get("product_id");
    if (!productId || !/^\d{1,12}$/.test(productId)) return null;
    return {
      sourceId: productId,
      canonicalUrl: `https://www.melonbooks.co.jp/detail/detail.php?product_id=${productId}`,
    };
  },
  async fetch(parsed, { hintType }) {
    const { text: html } = await safeFetchText(parsed.canonicalUrl, {
      allowedHosts: IMPORT_HOSTS.melonbooks,
      headers: { Cookie: "AUTH_ADULT=1" },
    });
    return parseMelonbooksHtml(html, parsed.sourceId, parsed.canonicalUrl, hintType);
  },
};
