import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ anilist: vi.fn(), jikan: vi.fn(), jiten: vi.fn() }));
vi.mock("./anilist", async () => ({ ...(await vi.importActual<object>("./anilist")), searchAniList: mocks.anilist }));
vi.mock("./jikan", async () => ({ ...(await vi.importActual<object>("./jikan")), searchJikan: mocks.jikan }));
vi.mock("./jiten", async () => ({ ...(await vi.importActual<object>("./jiten")), searchJiten: mocks.jiten }));

const { searchExternal } = await import("./index");

const hit = (source: string, title: string) => ({ source, sourceId: "1", mediaType: "anime", title, titleNative: null, coverUrl: null, year: null, description: null, externalUrl: null, totalAmount: null, totalUnit: null, metadata: {} });

describe("anime search when AniList is down", () => {
  beforeEach(() => Object.values(mocks).forEach((m) => m.mockReset()));

  it("uses Jikan first, then the local Jiten mirror when Jikan is down too", async () => {
    mocks.anilist.mockRejectedValue(new Error("anilist timed out"));
    mocks.jikan.mockResolvedValue({ results: [hit("jikan", "From MAL")] });
    expect((await searchExternal("anime", "maid")).results.map((r) => r.source)).toEqual(["jikan"]);

    mocks.jikan.mockRejectedValue(new Error("jikan down"));
    mocks.jiten.mockResolvedValue({ results: [hit("jiten", "最近雇ったメイドが怪しい")] });
    expect((await searchExternal("anime", "最近雇ったメイド")).results.map((r) => r.title)).toEqual(["最近雇ったメイドが怪しい"]);
  });

  it("still reports the outage when the mirror has nothing either", async () => {
    mocks.anilist.mockRejectedValue(new Error("anilist timed out"));
    mocks.jikan.mockRejectedValue(new Error("jikan down"));
    mocks.jiten.mockResolvedValue({ results: [] });
    await expect(searchExternal("anime", "nothing")).rejects.toThrow("anilist timed out");
  });

  it("doesn't touch the mirror when AniList answered", async () => {
    mocks.anilist.mockResolvedValue({ results: [] });
    mocks.jikan.mockRejectedValue(new Error("jikan down"));
    expect((await searchExternal("anime", "nothing")).results).toEqual([]);
    expect(mocks.jiten).not.toHaveBeenCalled();
  });
});
