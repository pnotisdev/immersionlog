import "server-only";
import type { MediaType } from "@/db/schema";
import { IMPORT_HOSTS } from "./hosts";
import { absUrl, loadHtml, stripSiteSuffix, text } from "./html";
import { safeFetchText } from "./http";
import { cleanDescription, ImportError, type ImportResult, type SearchResult, type UrlImporter, yearFrom } from "./types";

const CARD_PATH_RE = /^\/cards\/(\d{6})\/card(\d+)\.html$/i;
const FILE_PATH_RE = /^\/cards\/(\d{6})\/files\/(\d+)_\d+\.html$/i;
const TITLE_SUFFIXES = [/\s*-\s*青空文庫.*$/i];

export interface ParsedAozoraCard {
  result: SearchResult;
  xhtmlUrl: string | null;
}

/**
 * Counts exact Japanese/prose characters in an Aozora Bunko XHTML work file,
 * stripping `<rt>` / `<rp>` furigana readings, `.notes` editorial markers, and whitespace.
 */
export function countAozoraCharacters(xhtml: string): number {
  const $ = loadHtml(xhtml);
  const root = $(".main_text").length ? $(".main_text").first() : $("body").first();
  root.find("rt, rp, .notes, script, style").remove();
  const raw = root.text().replace(/［＃[^］]*］/g, "").replace(/\s+/g, "");
  return [...raw].length;
}

export function parseAozoraCardHtml(
  html: string,
  sourceId: string,
  canonicalUrl: string,
  hintType?: MediaType,
): ParsedAozoraCard {
  const $ = loadHtml(html);

  const meta = new Map<string, string>();
  $("table.title_data tr, table tr").each((_, tr) => {
    const cells = $(tr).find("th, td");
    if (cells.length < 2) return;
    const label = cells.eq(0).text().replace(/[:：\s]+/g, "").trim();
    const value = cells.eq(1).text().replace(/\s+/g, " ").trim();
    if (label && value && !meta.has(label)) meta.set(label, value);
  });

  const title =
    meta.get("作品名") ||
    text($("h1")) ||
    stripSiteSuffix($("title").text(), TITLE_SUFFIXES);
  if (!title) throw new ImportError("no_title", sourceId);

  const author = meta.get("作家名") ?? (text($(".author_data a, h2")) || null);
  const orthography = meta.get("文字遣い種別") ?? null;
  const firstPub = meta.get("初出") ?? meta.get("底本") ?? null;
  const yearMatch = /(18\d{2}|19\d{2}|20\d{2})/.exec(firstPub ?? "");
  const year = yearMatch ? yearFrom(yearMatch[1]) : null;
  const description = meta.get("作品について") ?? meta.get("書き出し") ?? null;

  let xhtmlUrl: string | null = null;
  $('table.download a[href*="/files/"], a[href*="./files/"], a[href*="files/"]').each((_, el) => {
    const href = $(el).attr("href") ?? "";
    if (/\.html?$/i.test(href) && !xhtmlUrl) {
      xhtmlUrl = absUrl(href, canonicalUrl);
    }
  });

  const details: Record<string, string> = {};
  if (author) details.Author = author;
  if (orthography) details.Orthography = orthography;
  details.License = "Public Domain (Aozora Bunko)";

  const mediaType: MediaType = hintType === "light_novel" ? "light_novel" : "book";
  const result: SearchResult = {
    source: "aozora",
    sourceId,
    mediaType,
    title,
    titleNative: title,
    coverUrl: null,
    bannerUrl: null,
    year,
    description: cleanDescription(description),
    externalUrl: canonicalUrl,
    totalAmount: null,
    totalUnit: null,
    metadata: {
      language: "ja",
      ...(author ? { authors: [author] } : {}),
      details,
    },
  };
  return { result, xhtmlUrl };
}

export const aozoraImporter: UrlImporter = {
  source: "aozora",
  hosts: IMPORT_HOSTS.aozora,
  mediaTypes: ["book", "light_novel"],
  parse(url) {
    const cm = CARD_PATH_RE.exec(url.pathname);
    if (cm) {
      return {
        sourceId: `${cm[1]}:${cm[2]}`,
        canonicalUrl: `https://www.aozora.gr.jp/cards/${cm[1]}/card${cm[2]}.html`,
      };
    }
    const fm = FILE_PATH_RE.exec(url.pathname);
    if (fm) {
      return {
        sourceId: `${fm[1]}:${fm[2]}`,
        canonicalUrl: `https://www.aozora.gr.jp/cards/${fm[1]}/card${fm[2]}.html`,
      };
    }
    return null;
  },
  async fetch(parsed, { hintType }): Promise<ImportResult> {
    const warnings: string[] = [];
    const { text: cardHtml } = await safeFetchText(parsed.canonicalUrl, {
      allowedHosts: IMPORT_HOSTS.aozora,
    });
    const { result, xhtmlUrl } = parseAozoraCardHtml(cardHtml, parsed.sourceId, parsed.canonicalUrl, hintType);

    if (xhtmlUrl) {
      try {
        const { text: xhtml } = await safeFetchText(xhtmlUrl, {
          allowedHosts: IMPORT_HOSTS.aozora,
          maxBytes: 6 * 1024 * 1024,
        });
        const charCount = countAozoraCharacters(xhtml);
        if (charCount > 0) {
          result.totalAmount = charCount;
          result.totalUnit = "characters";
          const details = (result.metadata?.details as Record<string, string>) ?? {};
          details.Characters = charCount.toLocaleString("en-US");
          result.metadata = {
            ...result.metadata,
            characterCount: charCount,
            details,
          };
        }
      } catch {
        warnings.push("Imported Aozora Bunko metadata, but could not fetch the full XHTML text to count characters.");
      }
    }

    return { result, warnings };
  },
};
