import { afterEach, describe, expect, it, vi } from "vitest";
import { isAdultCover, isRestrictedCover, publicCover } from "@/lib/adult-cover";

vi.mock("@/lib/vndb-catalog", () => ({ rememberVns: vi.fn(), getVnRecords: vi.fn(async () => new Map()), vndbIdOf: vi.fn(async () => null) }));

const { getVnRecords, rememberVns } = await import("@/lib/vndb-catalog");
const { EMPTY_RELEASES, fetchVndbReleaseSummary, isAdultVn, parseScreenshots, parseVnTags, searchVndb, summarizeReleases, toVnRecord, vnToResult } = await import("./vndb");
type VndbVn = Parameters<typeof toVnRecord>[0];
type Release = Parameters<typeof summarizeReleases>[0][number];

const tag = (over: Partial<NonNullable<VndbVn["tags"]>[number]> = {}) => ({ id: "g1", name: "Tag", category: "cont", rating: 2.5, spoiler: 0, lie: false, ...over });
const vn = (over: Partial<VndbVn> = {}): VndbVn => ({
  id: "v1",
  title: "Title",
  alttitle: "題名",
  olang: "ja",
  released: "2010-04-28",
  description: "Text",
  rating: 85.4,
  votecount: 900,
  image: { url: "https://t.vndb.org/cv/1.jpg", sexual: 0, violence: 0 },
  length: 3,
  length_minutes: 1500,
  length_votes: 40,
  ...over,
});
const release = (over: Partial<Release> & { rtype?: "trial" | "partial" | "complete" } = {}): Release => {
  const { rtype = "complete", ...rest } = over;
  return { id: "r1", vns: [{ id: "v1", rtype }], platforms: ["win"], minage: 18, has_ero: true, freeware: false, voiced: 1, engine: null, patch: false, ...rest };
};
const summary = (...releases: Release[]) => summarizeReleases(releases).get("v1")!;

afterEach(() => vi.unstubAllGlobals());

describe("parseVnTags", () => {
  it("keeps category and spoiler level, strongest first, and drops lies, weak votes and unknown categories", () => {
    const tags = parseVnTags([
      tag({ id: "g1", name: "ADV", category: "tech", rating: 1.5 }),
      tag({ id: "g2", name: "Twist", spoiler: 2, rating: 2.9 }),
      tag({ id: "g3", name: "Sex Scenes", category: "ero", rating: 2 }),
      tag({ id: "g4", name: "False", lie: true, rating: 3 }),
      tag({ id: "g5", name: "Doubtful", rating: 1.49 }),
      tag({ id: "g6", name: "Odd", category: "misc" }),
      tag({ id: "g7", name: " " }),
    ]);
    expect(tags.map((t) => [t.name, t.category, t.spoiler])).toEqual([
      ["Twist", "cont", 2],
      ["Sex Scenes", "ero", 0],
      ["ADV", "tech", 0],
    ]);
  });
});

describe("parseScreenshots", () => {
  it("caps at eight with safe ones first, keeping each one's flags", () => {
    const shot = (n: number, sexual: number, violence = 0) => ({ url: `https://t.vndb.org/sf/${n}.jpg`, thumbnail: `https://t.vndb.org/st/${n}.jpg`, sexual, violence });
    const shots = parseScreenshots([shot(1, 2), shot(2, 0, 1), ...Array.from({ length: 7 }, (_, i) => shot(i + 3, 0.5))]);
    expect(shots).toHaveLength(8);
    expect(shots.slice(0, 7).every((s) => s.sexual < 1 && s.violence < 1)).toBe(true);
    expect(shots[7].sexual).toBe(2);
  });
});

describe("summarizeReleases", () => {
  it("takes the best voice tier, the age range, engines and platforms of Japanese releases", () => {
    const s = summary(
      release({ voiced: 2, engine: "KiriKiri" }),
      release({ voiced: 4, minage: 15, has_ero: false, platforms: ["ps2", "win"], engine: "HuneX" }),
      release({ voiced: null, engine: "KiriKiri", minage: null }),
    );
    expect(s).toMatchObject({ voicedLevel: 4, hasAllAgesRelease: true, minAge: { lowest: 15, highest: 18 }, engines: ["KiriKiri", "HuneX"], jpPlatforms: ["win", "ps2"], isFreeware: false, hasTrial: false });
  });

  it("doesn't take an 18+ game's all-ages trial or a patch for an all-ages release", () => {
    const s = summary(release(), release({ rtype: "trial", minage: 12, has_ero: false, freeware: true, voiced: 4 }), release({ patch: true, minage: 0, has_ero: false }));
    expect(s).toMatchObject({ hasAllAgesRelease: false, hasTrial: true, isFreeware: false, voicedLevel: 1 });
  });

  it("reads a missing age rating by whether the release has sexual content", () => {
    expect(summary(release({ minage: null, has_ero: false })).hasAllAgesRelease).toBe(true);
    expect(summary(release({ minage: null, has_ero: true })).hasAllAgesRelease).toBe(false);
  });

  it("only counts complete releases for platforms and freeware", () => {
    expect(summary(release({ rtype: "partial", platforms: ["web"], freeware: true }))).toMatchObject({ jpPlatforms: [], isFreeware: false });
    expect(summary(release({ freeware: true })).isFreeware).toBe(true);
  });
});

describe("adult and explicit are separate", () => {
  const allAges = { ...EMPTY_RELEASES, hasAllAgesRelease: true };

  it("is 18+ without an all-ages release, with strong ero tags, or when nothing is known", () => {
    expect(isAdultVn(EMPTY_RELEASES, [])).toBe(true);
    expect(isAdultVn(allAges, [])).toBe(false);
    expect(isAdultVn(allAges, parseVnTags([tag({ category: "ero", rating: 2.4 })]))).toBe(false);
    expect(isAdultVn(allAges, parseVnTags([tag({ category: "ero", rating: 2.6 })]))).toBe(true);
  });

  it("leaves an 18+ work's safe cover unblurred, but out of public images", () => {
    const r = vnToResult(toVnRecord(vn()));
    expect(r.metadata).toMatchObject({ adult: true, explicitCover: false });
    expect(isAdultCover(r.coverUrl)).toBe(false);
    expect(isRestrictedCover(r.coverUrl)).toBe(true);
    expect(publicCover(r.coverUrl)).toBeNull();
  });

  it("blurs an explicit cover even on an all-ages work", () => {
    const r = vnToResult(toVnRecord(vn({ image: { url: "https://t.vndb.org/cv/2.jpg", sexual: 0, violence: 1.2 } }), allAges));
    expect(r.metadata).toMatchObject({ adult: false, explicitCover: true });
    expect(r.coverUrl).toBe("https://t.vndb.org/cv/2.jpg#adult");
    expect(publicCover(r.coverUrl)).toBeNull();
  });

  it("leaves an all-ages work with a safe cover alone", () => {
    expect(vnToResult(toVnRecord(vn(), allAges)).coverUrl).toBe("https://t.vndb.org/cv/1.jpg");
  });
});

describe("toVnRecord", () => {
  it("keeps relations with their direction and folds every title for searching", () => {
    const r = toVnRecord(
      vn({
        titles: [
          { lang: "ja", title: "題名", latin: "Daimei", official: true, main: true },
          { lang: "en", title: "The Title!", latin: null, official: true },
        ],
        relations: [{ id: "v2", title: "Two", relation: "seq", relation_official: true }],
        platforms: ["win", "psv"],
      }),
    );
    expect(r.relations).toEqual([{ id: "v2", title: "Two", relation: "seq", official: true }]);
    expect(r.searchText?.split("\n")).toEqual(["title", "題名", "daimei", "thetitle"]);
    expect(r.platforms).toEqual(["win", "psv"]);
    expect(r.releaseYear).toBe(2010);
  });

  it("doesn't put spoiler or ero tags in the stored metadata", () => {
    const r = toVnRecord(vn({ tags: [tag({ name: "Open" }), tag({ name: "Secret", spoiler: 1 }), tag({ name: "Lewd", category: "ero" })] }));
    expect(vnToResult(r).metadata?.tags).toEqual(["Open"]);
  });
});

describe("requests", () => {
  const stub = (byEndpoint: { vn?: unknown[]; release?: (page: number) => { results: unknown[]; more: boolean } }) => {
    const bodies: { url: string; body: Record<string, unknown> }[] = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body));
      bodies.push({ url, body });
      return Response.json(url.endsWith("/release") ? (byEndpoint.release?.(body.page) ?? { results: [], more: false }) : { results: byEndpoint.vn ?? [], more: false });
    });
    return bodies;
  };

  it("pages through releases and ignores other VNs sharing one", async () => {
    const bodies = stub({
      release: (page) => (page === 1 ? { results: [release()], more: true } : { results: [{ ...release({ voiced: 4 }), vns: [{ id: "v1", rtype: "complete" }, { id: "v9", rtype: "complete" }] }], more: false }),
    });
    const out = await fetchVndbReleaseSummary(["v1", "nonsense"]);
    expect(bodies).toHaveLength(2);
    expect([...out.keys()]).toEqual(["v1"]);
    expect(out.get("v1")?.voicedLevel).toBe(4);
  });

  it("search hides 18+ works unless allowed, and mirrors what it saw", async () => {
    const vns = [vn({ id: "v1" }), vn({ id: "v2" })];
    const releases = () => ({ results: [{ ...release({ minage: 12, has_ero: false }), vns: [{ id: "v2", rtype: "complete" as const }] }, release()], more: false });
    stub({ vn: vns, release: releases });
    expect((await searchVndb("x")).results.map((r) => r.sourceId)).toEqual(["v2"]);
    expect((await searchVndb("x", { allowAdult: true })).results.map((r) => r.sourceId)).toEqual(["v1", "v2"]);
    expect(rememberVns).toHaveBeenCalled();
  });

  it("search skips /kana/release for VNs already present in the local mirror", async () => {
    const cached = toVnRecord(vn({ id: "v2" }), { ...EMPTY_RELEASES, hasAllAgesRelease: true });
    vi.mocked(getVnRecords).mockResolvedValueOnce(new Map([["v2", cached]]));
    const bodies = stub({ vn: [vn({ id: "v2" })] });
    const res = await searchVndb("x");
    expect(res.results.map((r) => r.sourceId)).toEqual(["v2"]);
    expect(bodies).toHaveLength(1);
    expect(bodies[0].url).toMatch(/\/vn$/);
  });
});
