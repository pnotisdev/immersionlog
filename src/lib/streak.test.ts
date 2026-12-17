import { describe, expect, it } from "vitest";
import { longestStreak } from "./progression";
import { computeStreak } from "./queries";

function totals(days: string[]) {
  return new Map(days.map((d) => [d, { seconds: 1800 }]));
}

describe("computeStreak", () => {
  it("counts strict consecutive days ending today or yesterday", () => {
    const m = totals(["2026-12-08", "2026-12-09", "2026-12-10"]);
    expect(computeStreak(m, "2026-12-10", "2026-12-09", false)).toBe(3);

    const missedYesterday = totals(["2026-12-07", "2026-12-08", "2026-12-10"]);
    expect(computeStreak(missedYesterday, "2026-12-10", "2026-12-09", false)).toBe(1);
  });

  it("bridges a single rest day per 7 calendar days when grace is enabled", () => {
    // Active Dec 1..6, rest Dec 7, active Dec 8..10 -> 9 active days bridged
    const m = totals([
      "2026-12-01",
      "2026-12-02",
      "2026-12-03",
      "2026-12-04",
      "2026-12-05",
      "2026-12-06",
      "2026-12-08",
      "2026-12-09",
      "2026-12-10",
    ]);
    expect(computeStreak(m, "2026-12-10", "2026-12-09", true)).toBe(9);
    expect(computeStreak(m, "2026-12-10", "2026-12-09", false)).toBe(3);
  });

  it("breaks on 2 consecutive missed days or 2 missed days inside 7 days", () => {
    const twoConsecutive = totals(["2026-12-06", "2026-12-07", "2026-12-10"]);
    expect(computeStreak(twoConsecutive, "2026-12-10", "2026-12-09", true)).toBe(1);

    // Missed Dec 7 AND Dec 4 (only 3 days apart)
    const twoInWeek = totals(["2026-12-02", "2026-12-03", "2026-12-05", "2026-12-06", "2026-12-08", "2026-12-09", "2026-12-10"]);
    expect(computeStreak(twoInWeek, "2026-12-10", "2026-12-09", true)).toBe(5);
  });

  it("keeps streak alive today if yesterday was a rest day", () => {
    const m = totals(["2026-12-07", "2026-12-08"]);
    expect(computeStreak(m, "2026-12-10", "2026-12-09", true)).toBe(2);
    expect(computeStreak(m, "2026-12-10", "2026-12-09", false)).toBe(0);
  });
});

describe("longestStreak", () => {
  // Active Dec 1..6, rest Dec 7, active Dec 8..10.
  const days = ["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06", "2026-12-08", "2026-12-09", "2026-12-10"];

  it("follows the same rest-day rule as the current streak", () => {
    expect(longestStreak(days)).toBe(6);
    expect(longestStreak(days, true)).toBe(9);
    expect(longestStreak(days, true)).toBeGreaterThanOrEqual(computeStreak(totals(days), "2026-12-10", "2026-12-09", true));
  });

  it("keeps the longest run from the past, and lets two missed days end it", () => {
    const past = [...days, "2026-12-13", "2026-12-14"];
    expect(longestStreak(past, true)).toBe(9);
    // Two rest days a week apart are both bridged; two within a week are not.
    expect(longestStreak(["2026-11-01", "2026-11-03", "2026-11-04", "2026-11-05", "2026-11-06", "2026-11-07", "2026-11-08", "2026-11-10"], true)).toBe(8);
    expect(longestStreak(["2026-11-01", "2026-11-03", "2026-11-05"], true)).toBe(2);
  });
});
