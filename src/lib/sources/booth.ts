import "server-only";
import type { MediaType } from "@/db/schema";
import { markAdultCover } from "@/lib/adult-cover";
import { IMPORT_HOSTS, isBoothHost } from "./hosts";
import { absUrl } from "./html";
import { safeFetchJson } from "./http";
import { cleanDescription, ImportError, type ImportResult, type SearchResult, type UrlImporter } from "./types";

const ITEM_PATH_RE = /^\/(?:ja|en)?\/?items\/(\d{1,12})(?:\/|$)/;
const COVER_HOSTS = ["booth.pximg.net"];

export interface BoothItemJson {
  id?: number;
  name?: string | null;
  description?: string | null;
  is_adult?: boolean | null;
  url?: string | null;
  published_at?: string | null;
  category?: { name?: string | null } | null;
  shop?: { name?: string | null; url?: string | null } | null;
  images?: { original?: string | null; resized?: string | null }[] | null;
  tags?: { name?: string | null }[] | null;
}

function inferBoothMediaType(categoryName: string | null | undefined, hintType?: MediaType): MediaType {
  if (hintType && ["manga", "light_novel", "book", "visual_novel", "drama_cd", "game"].includes(hintType)) {
    return hintType;
  }
  const cat = categoryName ?? "";
  if (/音声|ボイス|asmr|ドラマcd|シチュエーション/i.test(cat)) return "drama_cd";
  if (/小説|ライトノベル|文芸/i.test(cat)) return "light_novel";
  if (/ゲーム|ノベルゲーム|rpg/i.test(cat)) return "game";
  if (/漫画|マンガ|コミック|同人誌/i.test(cat)) return "manga";
  return "manga";
}

export function parseBoothJson(item: BoothItemJson, sourceId: string, canonicalUrl: string, hintType?: MediaType): ImportResult {
  const warnings: string[] = [];
  const title = item.name?.trim();
  if (!title) throw new ImportError("no_title", sourceId);

  const isAdult = Boolean(item.is_adult);
  const rawCover = item.images?.[0]?.original ?? item.images?.[0]?.resized ?? null;
  let coverUrl = absUrl(rawCover, canonicalUrl);
  if (coverUrl && !COVER_HOSTS.includes(new URL(coverUrl).hostname)) {
    coverUrl = null;
    warnings.push("The cover image is on an unexpected host, so it wasn't imported.");
  }
  if (isAdult) coverUrl = markAdultCover(coverUrl);

  const tags = (item.tags ?? [])
    .map((t) => t.name?.trim())
    .filter((t): t is string => Boolean(t))
    .slice(0, 8);

  const details: Record<string, string> = {};
  if (item.shop?.name?.trim()) details.Circle = item.shop.name.trim();
  if (item.category?.name?.trim()) details.Category = item.category.name.trim();
  if (tags.length) details.Tags = tags.slice(0, 5).join(", ");

  const mediaType = inferBoothMediaType(item.category?.name, hintType);
  const year = item.published_at ? Number(item.published_at.slice(0, 4)) || null : null;

  const result: SearchResult = {
    source: "booth",
    sourceId,
    mediaType,
    title,
    titleNative: title,
    coverUrl,
    bannerUrl: null,
    year,
    description: cleanDescription(item.description),
    externalUrl: canonicalUrl,
    totalAmount: null,
    totalUnit: null,
    metadata: {
      language: "ja",
      ...(tags.length ? { tags } : {}),
      ...(isAdult ? { adult: true } : {}),
      ...(Object.keys(details).length ? { details } : {}),
    },
  };
  return { result, warnings };
}

export const boothImporter: UrlImporter = {
  source: "booth",
  hosts: IMPORT_HOSTS.booth,
  matchHost: isBoothHost,
  mediaTypes: ["manga", "light_novel", "book", "visual_novel", "drama_cd", "game"],
  parse(url) {
    const m = ITEM_PATH_RE.exec(url.pathname);
    if (!m) return null;
    return {
      sourceId: m[1],
      canonicalUrl: `https://booth.pm/ja/items/${m[1]}`,
    };
  },
  async fetch(parsed, { hintType }) {
    const jsonUrl = `https://booth.pm/ja/items/${parsed.sourceId}.json`;
    const data = await safeFetchJson<BoothItemJson>(jsonUrl, { allowedHosts: IMPORT_HOSTS.booth });
    return parseBoothJson(data, parsed.sourceId, parsed.canonicalUrl, hintType);
  },
};
