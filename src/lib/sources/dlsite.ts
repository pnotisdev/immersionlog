/*
 * DLsite (www.dlsite.com) — doujinshi, manga, visual novels, drama CDs / ASMR, and indie games.
 * Uses DLsite's public JSON product endpoint:
 *   https://www.dlsite.com/{site}/api/=/product.json?workno={RJ...}
 *
 * Adult storefronts / R18 works (age_category === 3 or maniax/girls/bl/pro/ecchi-eng)
 * are always flagged `metadata.adult = true` so covers are marked `#adult` (blurred by
 * default) and excluded from public /titles, sitemap, and Discover.
 */
import "server-only";
import type { MediaType } from "@/db/schema";
import { IMPORT_HOSTS } from "./hosts";
import { safeFetchJson } from "./http";
import { cleanDescription, ImportError, type ImportResult, type SearchResult, type UrlImporter, yearFrom } from "./types";

const DLSITE_PATH_RE =
  /^\/(home|maniax|girls|bl|pro|books|ai|eng|ecchi-eng)\/(?:work|announce)\/=\/product_id\/((?:RJ|BJ|VJ)\d{4,10})(?:\.html)?\/?$/i;
const ADULT_SITES = new Set(["maniax", "girls", "bl", "pro", "ecchi-eng"]);
const IMAGE_HOST = "img.dlsite.jp";

export interface DlsiteProduct {
  workno?: string;
  work_name?: string;
  work_type?: string;
  work_type_string?: string;
  age_category?: number;
  maker_name?: string;
  intro_s?: string;
  regist_date?: string;
  page_count?: number;
  image_main?: { url?: string | null } | null;
  genres?: { name?: string }[];
  creaters?: {
    voice_by?: { name?: string }[];
    scenario_by?: { name?: string }[];
    illust_by?: { name?: string }[];
  };
}

function allowedDlsiteCover(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const normalized = raw.startsWith("//") ? `https:${raw}` : raw.replace(/^http:/, "https:");
  try {
    const u = new URL(normalized);
    return u.protocol === "https:" && u.hostname === IMAGE_HOST ? u.toString() : null;
  } catch {
    return null;
  }
}

function mapDlsiteMediaType(workType: string | undefined, hintType?: MediaType): MediaType {
  switch (workType?.toUpperCase()) {
    case "SOU":
      return "drama_cd";
    case "MNG":
    case "ICG":
    case "SCM":
      return "manga";
    case "NRE":
    case "ET3":
      return "light_novel";
    case "MOV":
      return "anime";
    case "ADV":
    case "NVL":
      return "visual_novel";
    case "RPG":
    case "SLN":
    case "ACN":
    case "STG":
    case "PZL":
    case "TBL":
    case "ETC":
      return hintType === "visual_novel" ? "visual_novel" : "game";
    default:
      return hintType ?? "game";
  }
}

export function fromDlsiteProduct(
  product: DlsiteProduct,
  opts: { site: string; workno: string; canonicalUrl: string; hintType?: MediaType },
): ImportResult {
  const title = product.work_name?.trim();
  if (!title) throw new ImportError("no_title", opts.workno);

  const mediaType = mapDlsiteMediaType(product.work_type, opts.hintType);
  const adult = product.age_category === 3 || ADULT_SITES.has(opts.site.toLowerCase());
  const coverUrl = allowedDlsiteCover(product.image_main?.url);
  const pages = typeof product.page_count === "number" && product.page_count > 0 && mediaType === "manga" ? product.page_count : null;

  const details: Record<string, string> = {};
  if (product.maker_name?.trim()) details.Circle = product.maker_name.trim();
  if (product.work_type_string?.trim()) details.Format = product.work_type_string.trim();
  const cvs = (product.creaters?.voice_by ?? []).map((c) => c.name?.trim()).filter((n): n is string => Boolean(n));
  if (cvs.length) details.CV = cvs.slice(0, 4).join(", ");
  const genres = (product.genres ?? []).map((g) => g.name?.trim()).filter((n): n is string => Boolean(n));
  if (genres.length) details.Genres = genres.slice(0, 5).join(", ");
  if (product.regist_date) details.Released = product.regist_date.slice(0, 10);

  const result: SearchResult = {
    source: "dlsite",
    sourceId: opts.workno,
    mediaType,
    title,
    titleNative: null,
    coverUrl,
    bannerUrl: null,
    year: yearFrom(product.regist_date),
    description: cleanDescription(product.intro_s),
    externalUrl: opts.canonicalUrl,
    totalAmount: pages,
    totalUnit: pages ? "pages" : null,
    metadata: {
      language: "ja",
      workno: opts.workno,
      ...(adult ? { adult: true } : {}),
      details,
    },
  };
  return { result, warnings: [] };
}

export const dlsiteImporter: UrlImporter = {
  source: "dlsite",
  hosts: IMPORT_HOSTS.dlsite,
  mediaTypes: ["visual_novel", "manga", "drama_cd", "game", "light_novel"],
  parse(url) {
    const m = DLSITE_PATH_RE.exec(url.pathname);
    if (!m) return null;
    const site = m[1].toLowerCase();
    const workno = m[2].toUpperCase();
    return {
      sourceId: `${site}:${workno}`,
      canonicalUrl: `https://www.dlsite.com/${site}/work/=/product_id/${workno}.html`,
    };
  },
  async fetch(parsed, { hintType }) {
    const [site, workno] = parsed.sourceId.split(":");
    if (!site || !workno) throw new ImportError("invalid_url", parsed.sourceId);
    const apiUrl = new URL(`https://www.dlsite.com/${site}/api/=/product.json`);
    apiUrl.searchParams.set("workno", workno);
    const list = await safeFetchJson<DlsiteProduct[]>(apiUrl, { allowedHosts: IMPORT_HOSTS.dlsite });
    const product = Array.isArray(list) ? list[0] : null;
    if (!product) throw new ImportError("not_found", workno);
    const out = fromDlsiteProduct(product, { site, workno, canonicalUrl: parsed.canonicalUrl, hintType });
    // Store sourceId as canonical RJ/BJ/VJ code across site sections so links deduplicate cleanly.
    out.result.sourceId = workno;
    return out;
  },
};
