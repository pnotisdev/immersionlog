import { cleanDescription, FETCH_TIMEOUT_MS, type SearchResponse, type SearchResult, yearFrom } from "./types";

const ENDPOINT = "https://api.vndb.org/kana/vn";
const FIELDS = "id,title,alttitle,image.url,image.sexual,image.violence,released,length_minutes,description";

interface VndbVn {
  id: string; // "v17"
  title: string;
  alttitle: string | null;
  image: { url: string; sexual: number; violence: number } | null;
  released: string | null; // "2004-08-26" | "tba"
  length_minutes: number | null;
  description: string | null;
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

function toResult(vn: VndbVn): SearchResult {
  // VNDB flags covers 0-2 for sexual/violent content; only surface clearly safe ones.
  const safeCover = vn.image && vn.image.sexual < 1 && vn.image.violence < 1 ? vn.image.url : null;
  return {
    source: "vndb",
    sourceId: vn.id,
    mediaType: "visual_novel",
    title: vn.title,
    titleNative: vn.alttitle,
    coverUrl: safeCover,
    bannerUrl: null,
    year: yearFrom(vn.released),
    description: cleanDescription(vn.description),
    externalUrl: `https://vndb.org/${vn.id}`,
    totalAmount: null,
    totalUnit: null,
    metadata: { lengthMinutes: vn.length_minutes },
  };
}

export async function searchVndb(q: string): Promise<SearchResponse> {
  const results = await post({ filters: ["search", "=", q], results: 12, sort: "searchrank" });
  return { results: results.map(toResult) };
}

/** One VN by id ("v17"), or null. */
export async function getVndb(id: string): Promise<SearchResult | null> {
  if (!/^v\d{1,7}$/.test(id)) return null;
  const [vn] = await post({ filters: ["id", "=", id], results: 1 });
  return vn ? toResult(vn) : null;
}

/** Most-voted Japanese-original VNs — the Discover shelf. Callers cache. */
export async function browseVndb(limit = 24): Promise<SearchResult[]> {
  const results = await post({
    filters: ["olang", "=", "ja"],
    results: limit,
    sort: "votecount",
    reverse: true,
  });
  // Covers flagged as explicit come back null; those tiles would just be empty boxes.
  return results.map(toResult).filter((r) => r.coverUrl);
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
  return results.map(toResult).filter((r) => r.coverUrl);
}
