import { afterEach, describe, expect, it, vi } from "vitest";
import { AnkiConnectError, escapeAnkiDeckQuery, fetchAnkiSnapshot, isValidAnkiUrl, sumTodayReviewMs } from "./ankiconnect";

describe("AnkiConnect helpers", () => {
  it("accepts only loopback URLs", () => {
    expect(isValidAnkiUrl("http://127.0.0.1:8765")).toBe(true);
    expect(isValidAnkiUrl("http://localhost:8765/")).toBe(true);
    expect(isValidAnkiUrl("https://evil.com:8765")).toBe(false);
    expect(isValidAnkiUrl("http://192.168.1.50:8765")).toBe(false);
    expect(isValidAnkiUrl("http://user:pass@127.0.0.1:8765")).toBe(false);
    expect(isValidAnkiUrl("not a url")).toBe(false);
  });

  it("escapes quotes and backslashes in deck queries", () => {
    expect(escapeAnkiDeckQuery('Japanese::Kaishi "1.5k"\\v2')).toBe('deck:"Japanese::Kaishi \\"1.5k\\"\\\\v2"');
  });

  it("sums only today's reviews and clamps individual outliers at 120s", () => {
    const startOfToday = 1_700_000_000_000;
    const total = sumTodayReviewMs(
      {
        "101": [
          { id: startOfToday - 5000, time: 15_000 }, // yesterday -> ignored
          { id: startOfToday + 1000, time: 9_000 }, // today -> 9s
          { id: startOfToday + 20_000, time: 450_000 }, // today idle -> clamped to 120s
        ],
        "102": [{ id: startOfToday + 50_000, time: 12_000 }], // today -> 12s
      },
      startOfToday,
    );
    expect(total).toBe(141_000);
  });
});

describe("fetchAnkiSnapshot", () => {
  afterEach(() => vi.unstubAllGlobals());

  const today = new Date();
  const midnight = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  // 1,200 cards reviewed today, 5 s each, so every chunk of 500 has to be read.
  const todayCards = Array.from({ length: 1200 }, (_, i) => 1000 + i);

  /** A stand-in for AnkiConnect that records each HTTP request it gets. */
  function fakeAnki(opts: { failReviews?: boolean; textIds?: boolean } = {}) {
    const requests: { action: string; params?: Record<string, unknown> }[] = [];
    const run = ({ action, params }: { action: string; params?: Record<string, unknown> }): unknown => {
      if (action === "version") return 6;
      if (action === "deckNames") return ["Mining", "Kaishi"];
      if (action === "getNumCardsReviewedToday") return 1500;
      if (action === "getNumCardsReviewedByDay") return [["2026-12-18", 1500], ["2026-12-17", 300]];
      if (action === "findCards") {
        const q = String(params?.query);
        const ids = q.includes("rated:1") ? todayCards : q.includes("is:due") ? [1, 2, 3] : q.includes("-is:suspended") ? [1, 2] : [1, 2, 3, 4];
        return opts.textIds ? ids.map(String) : ids;
      }
      if (action === "getReviewsOfCards") {
        if (opts.failReviews) throw new Error("collection is not available");
        const cards = params?.cards as unknown[];
        expect(cards.every((c) => typeof c === "number")).toBe(true);
        expect(cards.length).toBeLessThanOrEqual(500);
        return Object.fromEntries(cards.map((c) => [String(c), [{ id: midnight - 1000, time: 9000 }, { id: midnight + Number(c), time: 5000 }]]));
      }
      throw new Error("unsupported action " + action);
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        const body = JSON.parse(String(init.body));
        requests.push(body);
        const wrap = (b: { action: string; params?: Record<string, unknown> }) => {
          try {
            return { result: run(b), error: null };
          } catch (err) {
            return { result: null, error: (err as Error).message };
          }
        };
        const reply = body.action === "multi" ? { result: body.params.actions.map(wrap), error: null } : wrap(body);
        return new Response(JSON.stringify(reply), { status: 200 });
      }),
    );
    return requests;
  }

  it("asks for everything in one batch and times every card reviewed today", async () => {
    const requests = fakeAnki();
    const snap = await fetchAnkiSnapshot({ url: "http://127.0.0.1:9000" });
    expect(requests.map((r) => r.action)).toEqual(["version", "multi", "getReviewsOfCards", "getReviewsOfCards", "getReviewsOfCards"]);
    expect(snap).toMatchObject({ version: 6, reviewedToday: 1500, studySecondsToday: 6000, dueCards: 3, matureCards: 2 });
    expect(snap.decks).toEqual(["Kaishi", "Mining"]);
    expect(snap.recentDays.map((d) => d.count)).toEqual([300, 1500]);
  });

  it("sends card ids as numbers even when they arrive as text", async () => {
    fakeAnki({ textIds: true });
    expect((await fetchAnkiSnapshot()).studySecondsToday).toBe(6000);
  });

  it("reports study time as unavailable instead of guessing when review times can't be read", async () => {
    fakeAnki({ failReviews: true });
    const snap = await fetchAnkiSnapshot();
    expect(snap.studySecondsToday).toBeNull();
    expect(snap.reviewedToday).toBe(1500);
  });

  it("says nothing answered when the connection fails", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("Failed to fetch"))));
    await expect(fetchAnkiSnapshot({ url: "http://127.0.0.1:9000" })).rejects.toMatchObject({
      code: "unreachable",
      endpoint: "http://127.0.0.1:9000",
    });
    await expect(fetchAnkiSnapshot({ url: "http://example.com" })).rejects.toBeInstanceOf(AnkiConnectError);
  });

  it("points at Chrome's local network permission when that is what's in the way", async () => {
    const permission = (state: PermissionState) =>
      vi.stubGlobal("navigator", {
        permissions: {
          query: async ({ name }: { name: string }) => {
            if (name !== "loopback-network") throw new TypeError("unknown permission");
            return { state };
          },
        },
      });
    const fetchMock = vi.fn(async () => Promise.reject(new TypeError("Failed to fetch")));
    vi.stubGlobal("fetch", fetchMock);
    permission("denied");
    await expect(fetchAnkiSnapshot()).rejects.toMatchObject({ code: "blocked" });
    expect(fetchMock).not.toHaveBeenCalled();
    permission("prompt");
    await expect(fetchAnkiSnapshot()).rejects.toMatchObject({ code: "permission" });
    permission("granted");
    await expect(fetchAnkiSnapshot()).rejects.toMatchObject({ code: "unreachable" });
  });
});
