import type { VnRelation, VnScreenshot, VnTag, vndbVns } from "@/db/schema";
import { markCover } from "@/lib/adult-cover";
import { getVnRecords, rememberVns } from "@/lib/vndb-catalog";
import { compactTitle } from "./jiten-deck";
import { IMPORT_HOSTS } from "./hosts";
import { cleanDescription, FETCH_TIMEOUT_MS, ImportError, type SearchResponse, type SearchResult, type UrlImporter, yearFrom } from "./types";

const API = "https://api.vndb.org/kana";

const VN_FIELDS = [
  "id,title,alttitle,olang,released,description,rating,votecount",
  "titles.lang,titles.title,titles.latin,titles.official,titles.main",
  "image.url,image.sexual,image.violence,image.dims",
  "length,length_minutes,length_votes",
  "developers.id,developers.name,developers.original",
  "platforms,languages",
  "tags.id,tags.name,tags.category,tags.rating,tags.spoiler,tags.lie",
  "screenshots.url,screenshots.thumbnail,screenshots.sexual,screenshots.violence,screenshots.release.id",
  "relations.id,relations.title,relations.relation,relations.relation_official",
].join(",");

const RELEASE_FIELDS = "id,vns.id,vns.rtype,platforms,minage,has_ero,freeware,voiced,engine,patch";

/** A row of the local mirror (src/db/schema/vndb.ts); everything the app shows is built from one. */
export type VnRecord = typeof vndbVns.$inferSelect;

/** What /kana/vn returns for VN_FIELDS. */
export interface VndbVn {
  id: string; // "v17"
  title: string;
  alttitle: string | null;
  olang?: string | null;
  released: string | null; // "2004-08-26" | "2004" | "TBA"
  description: string | null;
  rating?: number | null;
  votecount?: number | null;
  titles?: { lang: string; title: string; latin: string | null; official?: boolean; main?: boolean }[];
  image: { url: string; sexual: number; violence: number; dims?: [number, number] } | null;
  length?: number | null;
  length_minutes: number | null;
  length_votes?: number | null;
  developers?: { id?: string; name: string | null; original?: string | null }[];
  platforms?: string[];
  languages?: string[];
  tags?: { id: string; name: string | null; category: string; rating: number; spoiler: number; lie?: boolean }[];
  screenshots?: { url: string; thumbnail: string; sexual: number; violence: number; release?: { id: string } | null }[];
  relations?: { id: string; title: string; relation: string; relation_official: boolean }[];
}

/** What /kana/release returns for RELEASE_FIELDS. */
export interface VndbRelease {
  id: string;
  vns: { id: string; rtype: "trial" | "partial" | "complete" }[];
  platforms?: string[] | null;
  minage: number | null;
  has_ero?: boolean | null;
  freeware?: boolean | null;
  voiced?: number | null;
  engine?: string | null;
  patch?: boolean | null;
}

/** A VN's Japanese releases, boiled down. */
export interface VndbReleaseSummary {
  /** 1 not voiced, 2 ero scenes only, 3 partially, 4 fully; null when no release says. */
  voicedLevel: number | null;
  hasAllAgesRelease: boolean;
  minAge: { lowest: number | null; highest: number | null };
  isFreeware: boolean;
  hasTrial: boolean;
  engines: string[];
  jpPlatforms: string[];
}

export const EMPTY_RELEASES: VndbReleaseSummary = {
  voicedLevel: null,
  hasAllAgesRelease: false,
  minAge: { lowest: null, highest: null },
  isFreeware: false,
  hasTrial: false,
  engines: [],
  jpPlatforms: [],
};

// --- Transport -------------------------------------------------------------------------

export class VndbHttpError extends Error {
  constructor(readonly status: number, readonly retryAfterMs: number | null) {
    super(`VNDB responded ${status}`);
    this.name = "VndbHttpError";
  }
}

export interface VndbTransport {
  /** Replaced by the sync script with one that paces and retries. */
  post<T>(endpoint: "vn" | "release", body: Record<string, unknown>): Promise<{ results: T[]; more: boolean }>;
}

export const directTransport: VndbTransport = {
  async post<T>(endpoint: "vn" | "release", body: Record<string, unknown>) {
    const res = await fetch(`${API}/${endpoint}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (!res.ok) {
      const after = Number(res.headers.get("retry-after"));
      throw new VndbHttpError(res.status, after > 0 ? after * 1000 : null);
    }
    const json = (await res.json()) as { results: T[]; more?: boolean };
    return { results: json.results ?? [], more: json.more === true };
  },
};

const VN_ID = /^v\d{1,7}$/;
const validIds = (ids: string[], max = 100) => [...new Set(ids)].filter((id) => VN_ID.test(id)).slice(0, max);
/** VNDB rejects an "or" with a single branch. */
const idFilter = (ids: string[]) => (ids.length === 1 ? ["id", "=", ids[0]] : ["or", ...ids.map((id) => ["id", "=", id])]);

// --- Parsing (pure) ----------------------------------------------------------------------

const CATEGORIES = new Set(["cont", "tech", "ero"]);
const MIN_TAG_RATING = 1.5;
/** An ero tag rated this high means sexual content is part of the work, whatever its ports are rated. */
export const HIGH_ERO_RATING = 2.5;
const MAX_SCREENSHOTS = 8;
/** VNDB flags images 0–2 for each; from 1 ("suggestive"/"violent") up, the app treats them as explicit. */
export const isExplicitImage = (i: { sexual: number; violence: number }) => i.sexual >= 1 || i.violence >= 1;

/** Every believable tag with its category and spoiler level, strongest first. Tags voted "a lie" are dropped. */
export function parseVnTags(raw: VndbVn["tags"]): VnTag[] {
  return (raw ?? [])
    .filter((t) => t.name?.trim() && t.lie !== true && t.rating >= MIN_TAG_RATING && CATEGORIES.has(t.category))
    .map((t) => ({
      id: t.id,
      name: t.name!.trim(),
      category: t.category as VnTag["category"],
      rating: Math.round(t.rating * 100) / 100,
      spoiler: Math.min(2, Math.max(0, Math.round(t.spoiler))),
    }))
    .sort((a, b) => b.rating - a.rating || a.name.localeCompare(b.name));
}

/** Up to eight, safe ones first; each keeps its own flags so the page can filter or blur. */
export function parseScreenshots(raw: VndbVn["screenshots"]): VnScreenshot[] {
  const shots = (raw ?? []).filter((s) => s.url && s.thumbnail).map(({ url, thumbnail, sexual, violence }) => ({ url, thumbnail, sexual, violence }));
  return [...shots.filter((s) => !isExplicitImage(s)), ...shots.filter(isExplicitImage)].slice(0, MAX_SCREENSHOTS);
}

/**
 * One summary per VN from its Japanese releases. Trials and patches say nothing about the
 * finished work's age rating (the trial of an 18+ game is usually all-ages), so only
 * hasTrial reads them.
 */
export function summarizeReleases(releases: VndbRelease[]): Map<string, VndbReleaseSummary> {
  const out = new Map<string, VndbReleaseSummary>();
  for (const r of releases) {
    for (const vn of r.vns ?? []) {
      let s = out.get(vn.id);
      if (!s) out.set(vn.id, (s = { ...EMPTY_RELEASES, minAge: { ...EMPTY_RELEASES.minAge }, engines: [], jpPlatforms: [] }));
      if (vn.rtype === "trial") {
        s.hasTrial = true;
        continue;
      }
      if (r.patch) continue;
      if (r.voiced != null) s.voicedLevel = Math.max(s.voicedLevel ?? 0, r.voiced);
      if (r.minage != null ? r.minage < 18 : !r.has_ero) s.hasAllAgesRelease = true;
      if (r.minage != null) {
        s.minAge.lowest = Math.min(s.minAge.lowest ?? r.minage, r.minage);
        s.minAge.highest = Math.max(s.minAge.highest ?? r.minage, r.minage);
      }
      if (r.engine && !s.engines.includes(r.engine)) s.engines.push(r.engine);
      if (vn.rtype === "complete") {
        if (r.freeware) s.isFreeware = true;
        for (const p of r.platforms ?? []) if (!s.jpPlatforms.includes(p)) s.jpPlatforms.push(p);
      }
    }
  }
  return out;
}

/** 18+ when no Japanese release is all-ages (or nothing says one is), or sexual content is strongly tagged. */
export function isAdultVn(releases: Pick<VndbReleaseSummary, "hasAllAgesRelease">, tags: VnTag[]): boolean {
  return !releases.hasAllAgesRelease || tags.some((t) => t.category === "ero" && t.rating >= HIGH_ERO_RATING);
}

export function toVnRecord(vn: VndbVn, releases: VndbReleaseSummary = EMPTY_RELEASES, now = new Date()): VnRecord {
  const tags = parseVnTags(vn.tags);
  const ja = vn.titles?.find((t) => t.lang === "ja" && t.official !== false) ?? vn.titles?.find((t) => t.lang === "ja");
  const names = [vn.title, vn.alttitle, ...(vn.titles ?? []).flatMap((t) => [t.title, t.latin])].filter((t): t is string => Boolean(t));
  const search = [...new Set(names.map(compactTitle).filter(Boolean))];
  return {
    vndbId: vn.id,
    title: vn.title,
    titleNative: vn.alttitle ?? (ja && ja.title !== vn.title ? ja.title : null),
    olang: vn.olang ?? "ja",
    released: vn.released,
    releaseYear: yearFrom(vn.released),
    coverUrl: vn.image?.url ?? null,
    coverSexual: vn.image?.sexual ?? null,
    coverViolence: vn.image?.violence ?? null,
    explicitCover: vn.image ? isExplicitImage(vn.image) : false,
    isAdult: isAdultVn(releases, tags),
    hasAllAgesRelease: releases.hasAllAgesRelease,
    rating: vn.rating ?? null,
    votecount: vn.votecount ?? 0,
    lengthBucket: vn.length ?? null,
    lengthMinutes: vn.length_minutes ?? null,
    lengthVotes: vn.length_votes ?? null,
    voicedLevel: releases.voicedLevel,
    isFreeware: releases.isFreeware,
    hasTrial: releases.hasTrial,
    platforms: releases.jpPlatforms.length ? releases.jpPlatforms : (vn.platforms ?? []),
    languages: vn.languages ?? [],
    developers: (vn.developers ?? []).map((d) => d.name?.trim()).filter((n): n is string => Boolean(n)),
    engines: releases.engines,
    tags,
    screenshots: parseScreenshots(vn.screenshots),
    relations: (vn.relations ?? []).map((r): VnRelation => ({ id: r.id, title: r.title, relation: r.relation, official: r.relation_official === true })),
    description: cleanDescription(vn.description, 2000),
    searchText: search.length ? search.join("\n") : null,
    syncedAt: now,
  };
}

/** What media_items.metadata carries for a VNDB title. Tags, screenshots and relations stay in the mirror. */
export function vnMetadata(vn: VnRecord): Record<string, unknown> {
  const tags = vn.tags.filter((t) => t.category === "cont" && t.spoiler === 0 && t.rating >= 2).map((t) => t.name).slice(0, 6);
  const details: Record<string, string> = {};
  if (vn.developers.length) details.Developer = vn.developers.slice(0, 3).join(", ");
  if (vn.rating) details["VNDB rating"] = `${(vn.rating / 10).toFixed(2)}/10`;
  if (vn.lengthMinutes) {
    const hrs = Math.round((vn.lengthMinutes / 60) * 10) / 10;
    details["Est. length"] = hrs >= 1 ? `${hrs} h` : `${vn.lengthMinutes} min`;
  }
  if (vn.voicedLevel != null && vn.voicedLevel >= 3) details.Voice = vn.voicedLevel === 4 ? "Fully voiced (JP)" : "Partially voiced (JP)";
  if (tags.length) details.Tags = tags.slice(0, 5).join(", ");
  return {
    lengthMinutes: vn.lengthMinutes,
    lengthBucket: vn.lengthBucket,
    ...(vn.voicedLevel != null ? { voicedLevel: vn.voicedLevel } : {}),
    ...(vn.voicedLevel != null && vn.voicedLevel >= 3 ? { voiced: true } : {}),
    ...(vn.platforms.length ? { platforms: vn.platforms } : {}),
    ...(vn.engines.length ? { engines: vn.engines } : {}),
    ...(vn.isFreeware ? { freeware: true } : {}),
    ...(vn.hasTrial ? { trial: true } : {}),
    ...(tags.length ? { tags } : {}),
    // Always written, so a refresh can clear a flag that no longer holds.
    adult: vn.isAdult,
    explicitCover: vn.explicitCover,
    ...(Object.keys(details).length ? { details } : {}),
  };
}

export const vnCover = (vn: Pick<VnRecord, "coverUrl" | "isAdult" | "explicitCover">) =>
  markCover(vn.coverUrl, { adult: vn.isAdult, explicit: vn.explicitCover });

export function vnToResult(vn: VnRecord): SearchResult {
  return {
    source: "vndb",
    sourceId: vn.vndbId,
    mediaType: "visual_novel",
    title: vn.title,
    titleNative: vn.titleNative,
    coverUrl: vnCover(vn),
    bannerUrl: null,
    year: vn.releaseYear,
    description: cleanDescription(vn.description),
    externalUrl: `https://vndb.org/${vn.vndbId}`,
    totalAmount: null,
    totalUnit: null,
    metadata: vnMetadata(vn),
  };
}

// --- Requests ----------------------------------------------------------------------------

/** Japanese releases of these VNs (up to 100), summarized per VN. VNs without any are absent. */
export async function fetchVndbReleaseSummary(vnIds: string[], transport: VndbTransport = directTransport): Promise<Map<string, VndbReleaseSummary>> {
  const ids = validIds(vnIds);
  if (!ids.length) return new Map();
  const releases: VndbRelease[] = [];
  for (let page = 1; page <= 30; page++) {
    const res = await transport.post<VndbRelease>("release", {
      filters: ["and", ["lang", "=", "ja"], ["vn", "=", idFilter(ids)]],
      fields: RELEASE_FIELDS,
      sort: "id",
      results: 100,
      page,
    });
    releases.push(...res.results);
    if (!res.more) break;
    if (page === 30) {
      console.warn(`[vndb] release pagination hit 30-page cap for batch of ${ids.length} VNs`);
    }
  }
  const wanted = new Set(ids);
  return new Map([...summarizeReleases(releases)].filter(([id]) => wanted.has(id)));
}

async function withReleases(vns: VndbVn[], transport: VndbTransport): Promise<VnRecord[]> {
  const releases = await fetchVndbReleaseSummary(vns.map((v) => v.id), transport);
  return vns.map((vn) => toVnRecord(vn, releases.get(vn.id)));
}

/** Full records for up to 100 ids, releases included. */
export async function fetchVnRecords(vnIds: string[], transport: VndbTransport = directTransport): Promise<VnRecord[]> {
  const ids = validIds(vnIds);
  if (!ids.length) return [];
  const { results } = await transport.post<VndbVn>("vn", { filters: idFilter(ids), fields: VN_FIELDS, results: 100 });
  return withReleases(results, transport);
}

/** The most-voted Japanese-original VNs, `results` per page (100 at most). */
export async function fetchTopVnIds(count: number, transport: VndbTransport = directTransport): Promise<string[]> {
  const ids: string[] = [];
  for (let page = 1; ids.length < count; page++) {
    const { results, more } = await transport.post<{ id: string }>("vn", {
      filters: ["olang", "=", "ja"],
      fields: "id",
      sort: "votecount",
      reverse: true,
      results: 100,
      page,
    });
    ids.push(...results.map((r) => r.id));
    if (!more) break;
  }
  return ids.slice(0, count);
}

export async function searchVndb(q: string, opts: { allowAdult?: boolean } = {}): Promise<SearchResponse> {
  const { results } = await directTransport.post<VndbVn>("vn", {
    filters: ["search", "=", q],
    fields: VN_FIELDS,
    results: opts.allowAdult ? 12 : 24,
    sort: "searchrank",
  });
  if (!results.length) return { results: [] };

  const mirrored = await getVnRecords(results.map((r) => r.id)).catch(() => new Map<string, VnRecord>());
  const unmirrored = results.filter((r) => !mirrored.has(r.id));
  const fetchedById = new Map<string, VnRecord>();
  if (unmirrored.length > 0) {
    let fetched: VnRecord[];
    try {
      fetched = await withReleases(unmirrored, directTransport);
      rememberVns(fetched);
    } catch (err) {
      // No release data: nothing confirms an all-ages release, so safe mode shows none of them.
      console.warn("[vndb] release lookup failed:", err instanceof Error ? err.message : err);
      fetched = unmirrored.map((vn) => toVnRecord(vn));
    }
    for (const r of fetched) fetchedById.set(r.vndbId, r);
  }

  const ordered = results
    .map((vn) => mirrored.get(vn.id) ?? fetchedById.get(vn.id))
    .filter((r): r is VnRecord => Boolean(r));
  return { results: ordered.filter((r) => opts.allowAdult || !r.isAdult).slice(0, 12).map(vnToResult) };
}

/** One VN by id ("v17"), or null. Also refreshes its row in the local mirror. */
export async function getVndb(id: string): Promise<SearchResult | null> {
  const records = await fetchVnRecords([id]);
  if (!records.length) return null;
  rememberVns(records);
  return vnToResult(records[0]);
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

/**
 * Most-voted Japanese-original VNs that anyone may see: no 18+ works, no explicit covers.
 * The landing page uses this too. Callers cache.
 */
export async function browseVndb(limit = 24): Promise<SearchResult[]> {
  const { results } = await directTransport.post<VndbVn>("vn", {
    filters: ["and", ["olang", "=", "ja"], ["release", "=", ["and", ["lang", "=", "ja"], ["minage", "<", 18]]]],
    fields: VN_FIELDS,
    // Twice as many as needed: some have an all-ages port but are 18+ by their tags.
    results: Math.min(100, limit * 2),
    sort: "votecount",
    reverse: true,
  });
  const records = await withReleases(results, directTransport);
  rememberVns(records);
  return records.filter((r) => !r.isAdult && !r.explicitCover && r.coverUrl).slice(0, limit).map(vnToResult);
}

/**
 * Of these ids ("v11"), the VNs a safe shelf may show: not 18+, cover not flagged. For ids
 * the local mirror doesn't have yet. Callers cache.
 */
export async function allAgesVns(ids: string[]): Promise<Set<string>> {
  const records = await fetchVnRecords(ids);
  rememberVns(records);
  return new Set(records.filter((r) => !r.isAdult && !r.explicitCover && r.coverUrl).map((r) => r.vndbId));
}

/** Of these VNDB ids ("v11"), the VNs with at least one voiced Japanese release (voiced >= 3). */
export async function voicedVns(ids: string[]): Promise<Set<string>> {
  const releases = await fetchVndbReleaseSummary(ids);
  return new Set([...releases].filter(([, r]) => (r.voicedLevel ?? 0) >= 3).map(([id]) => id));
}
