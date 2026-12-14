import { markAdultCover } from "@/lib/adult-cover";
import { IMPORT_HOSTS } from "./hosts";
import { cleanDescription, FETCH_TIMEOUT_MS, ImportError, type SearchResponse, type SearchResult, type UrlImporter, yearFrom } from "./types";

const ENDPOINT = "https://api.vndb.org/kana/vn";
const FIELDS =
  "id,title,alttitle,image.url,image.sexual,image.violence,released,length_minutes,description,rating,votecount,developers.name,tags.name,tags.spoiler,tags.rating";

interface VndbVn {
  id: string; // "v17"
  title: string;
  alttitle: string | null;
  image: { url: string; sexual: number; violence: number } | null;
  released: string | null; // "2004-08-26" | "tba"
  length_minutes: number | null;
  description: string | null;
  rating?: number | null;
  votecount?: number | null;
  developers?: { name: string | null }[];
  tags?: { name: string | null; spoiler?: number; rating?: number }[];
}

async function post(body: Record<string, unknown>): Promise<VndbVn[]> {
  const res = await fetch(ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ fields: FIELDS, ...body }),
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`VNDB responded ${res.status}`);
  const json = (await res.json()) as { results: VndbVn[] };
  return json.results;
}

function toResult(vn: VndbVn, opts: { allowAdultCover?: boolean; voiced?: boolean } = {}): SearchResult {
  // VNDB flags covers 0-2 for sexual/violent content. Browse shelves stay strictly safe;
  // search/lookup/import keep the cover marked with #adult so opted-in learners can view it.
  const explicitCover = Boolean(vn.image && (vn.image.sexual >= 1 || vn.image.violence >= 1));
  const coverUrl = !vn.image
    ? null
    : explicitCover
      ? opts.allowAdultCover
        ? markAdultCover(vn.image.url)
        : null
      : vn.image.url;

  const devs = (vn.developers ?? []).map((d) => d.name?.trim()).filter((n): n is string => Boolean(n));
  const tags = (vn.tags ?? [])
    .filter((t) => t.name && (t.spoiler ?? 0) === 0 && (t.rating ?? 0) >= 2)
    .sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0))
    .map((t) => t.name!.trim())
    .filter(Boolean)
    .slice(0, 6);

  const details: Record<string, string> = {};
  if (devs.length) details.Developer = devs.slice(0, 3).join(", ");
  if (typeof vn.rating === "number" && vn.rating > 0) {
    details["VNDB rating"] = `${(vn.rating / 10).toFixed(2)}/10`;
  }
  if (typeof vn.length_minutes === "number" && vn.length_minutes > 0) {
    const hrs = Math.round((vn.length_minutes / 60) * 10) / 10;
    details["Est. length"] = hrs >= 1 ? `${hrs} h` : `${vn.length_minutes} min`;
  }
  if (opts.voiced) details.Voice = "Fully voiced (JP)";
  if (tags.length) details.Tags = tags.slice(0, 5).join(", ");

  return {
    source: "vndb",
    sourceId: vn.id,
    mediaType: "visual_novel",
    title: vn.title,
    titleNative: vn.alttitle,
    coverUrl,
    bannerUrl: null,
    year: yearFrom(vn.released),
    description: cleanDescription(vn.description),
    externalUrl: `https://vndb.org/${vn.id}`,
    totalAmount: null,
    totalUnit: null,
    metadata: {
      lengthMinutes: vn.length_minutes,
      ...(tags.length ? { tags } : {}),
      ...(opts.voiced ? { voiced: true } : {}),
      ...(explicitCover ? { adult: true } : {}),
      ...(Object.keys(details).length ? { details } : {}),
    },
  };
}

export async function searchVndb(q: string): Promise<SearchResponse> {
  const results = await post({ filters: ["search", "=", q], results: 12, sort: "searchrank" });
  return { results: results.map((vn) => toResult(vn, { allowAdultCover: true })) };
}

/** One VN by id ("v17"), or null. */
export async function getVndb(id: string): Promise<SearchResult | null> {
  if (!/^v\d{1,7}$/.test(id)) return null;
  const [vn] = await post({ filters: ["id", "=", id], results: 1 });
  return vn ? toResult(vn, { allowAdultCover: true }) : null;
}

export const vndbImporter: UrlImporter = {
  source: "vndb",
  hosts: IMPORT_HOSTS.vndb,
  fetchHosts: ["api.vndb.org"],
  mediaTypes: ["visual_novel"],
  parse(url) {
    const m = /^\/(v\d{1,7})(?:\/|$)/i.exec(url.pathname);
    if (!m) return null;
    const id = m[1].toLowerCase();
    return { sourceId: id, canonicalUrl: `https://vndb.org/${id}` };
  },
  async fetch(parsed) {
    let vn: SearchResult | null;
    try {
      vn = await getVndb(parsed.sourceId);
    } catch (err) {
      throw new ImportError(err instanceof Error && err.name === "TimeoutError" ? "timeout" : "upstream_status", String(err));
    }
    if (!vn) throw new ImportError("not_found", parsed.sourceId);
    return { result: vn, warnings: [] };
  },
};

/** Most-voted Japanese-original VNs — the Discover shelf. Callers cache. */
export async function browseVndb(limit = 24): Promise<SearchResult[]> {
  const results = await post({
    filters: ["olang", "=", "ja"],
    results: limit,
    sort: "votecount",
    reverse: true,
  });
  // Covers flagged as explicit come back null; those tiles would just be empty boxes.
  return results.map((vn) => toResult(vn, { allowAdultCover: false })).filter((r) => r.coverUrl);
}

/**
 * Of these ids ("v11"), the VNs with an all-ages release and a cover VNDB doesn't flag as
 * sexual: the ones a recommendation shelf may show. Callers cache.
 */
export async function allAgesVns(ids: string[]): Promise<Set<string>> {
  const valid = [...new Set(ids)].filter((id) => /^v\d{1,7}$/.test(id)).slice(0, 100);
  if (!valid.length) return new Set();
  const byId = valid.length === 1 ? ["id", "=", valid[0]] : ["or", ...valid.map((id) => ["id", "=", id])];
  const results = await post({ filters: ["and", byId, ["release", "=", ["minage", "<", 18]]], results: 100 });
  return new Set(results.filter((vn) => vn.image && vn.image.sexual < 1).map((vn) => vn.id));
}

/** Most-voted Japanese-original VNs with at least one fully voiced Japanese release. Callers cache. */
export async function browseVndbVoiced(limit = 24): Promise<SearchResult[]> {
  const results = await post({
    // voiced 4 = "fully voiced" in VNDB's release data.
    filters: ["and", ["olang", "=", "ja"], ["release", "=", ["and", ["voiced", "=", 4], ["lang", "=", "ja"]]]],
    results: limit,
    sort: "votecount",
    reverse: true,
  });
  return results.map((vn) => toResult(vn, { allowAdultCover: false, voiced: true })).filter((r) => r.coverUrl);
}

/** Of these VNDB ids ("v11"), the VNs with at least one voiced Japanese release (voiced >= 3). */
export async function voicedVns(ids: string[]): Promise<Set<string>> {
  const valid = [...new Set(ids)].filter((id) => /^v\d{1,7}$/.test(id)).slice(0, 100);
  if (!valid.length) return new Set();
  const byId = valid.length === 1 ? ["id", "=", valid[0]] : ["or", ...valid.map((id) => ["id", "=", id])];
  const results = await post({
    filters: ["and", byId, ["release", "=", ["and", ["voiced", ">=", 3], ["lang", "=", "ja"]]]],
    results: 100,
  });
  return new Set(results.map((vn) => vn.id));
}
