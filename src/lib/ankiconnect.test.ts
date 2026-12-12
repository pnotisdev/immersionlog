import { describe, expect, it } from "vitest";
import { escapeAnkiDeckQuery, isValidAnkiUrl, sumTodayReviewMs } from "./ankiconnect";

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
