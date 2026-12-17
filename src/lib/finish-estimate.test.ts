import { describe, expect, it } from "vitest";
import { finishEstimate } from "./finish-estimate";

const now = new Date("2026-12-17T12:00:00Z");
const daysAgo = (n: number) => new Date(now.getTime() - n * 86_400_000);
const base = { progressUnit: "pages", totalUnit: "pages", totalAmount: 300, now, tz: "UTC" };

describe("finishEstimate", () => {
  it("uses the pace of sessions that logged pages", () => {
    const sessions = [
      { startedAt: daysAgo(1), durationSeconds: 3600, amount: 30, amountUnit: "pages" },
      { startedAt: daysAgo(3), durationSeconds: 3600, amount: 30, amountUnit: "pages" },
      // No amount: counts toward the daily rate, not the pace.
      { startedAt: daysAgo(5), durationSeconds: 1800, amount: null, amountUnit: null },
    ];
    const est = finishEstimate({ ...base, sessions, progress: 100 });
    // 2 min a page, 200 pages left.
    expect(est?.secondsLeft).toBe(24_000);
    // 9000s over 14 days ≈ 643s a day → 38 days.
    expect(est?.finishKey).toBe("2027-01-24");
  });

  it("falls back to all time over progress", () => {
    const sessions = [{ startedAt: daysAgo(40), durationSeconds: 7200, amount: null, amountUnit: null }];
    const est = finishEstimate({ ...base, sessions, progress: 150 });
    expect(est).toEqual({ secondsLeft: 7200, finishKey: null });
  });

  it("needs a total in the same unit, some progress and half an hour of time", () => {
    const sessions = [{ startedAt: daysAgo(1), durationSeconds: 3600, amount: null, amountUnit: null }];
    expect(finishEstimate({ ...base, sessions, progress: 0 })).toBeNull();
    expect(finishEstimate({ ...base, sessions, progress: 300 })).toBeNull();
    expect(finishEstimate({ ...base, sessions, progress: 10, totalUnit: "chapters" })).toBeNull();
    expect(finishEstimate({ ...base, sessions: [{ ...sessions[0], durationSeconds: 600 }], progress: 10 })).toBeNull();
  });
});
