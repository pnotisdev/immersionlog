import { describe, expect, it } from "vitest";
import {
  GOAL_TEMPLATES,
  computeGoalPreset,
  detectGoalPreset,
  formatGoalDateRange,
  inclusiveDays,
  renewedDateRange,
} from "./goal-helpers";

describe("goal helpers", () => {
  const wed = new Date(2026, 11, 8, 12, 0, 0); // Dec 8, 2026 (Tuesday)

  it("computes calendar and rolling presets", () => {
    expect(computeGoalPreset("year", wed)).toEqual(["2026-01-01", "2026-12-31"]);
    expect(computeGoalPreset("month", wed)).toEqual(["2026-12-01", "2026-12-31"]);
    expect(computeGoalPreset("quarter", wed)).toEqual(["2026-10-01", "2026-12-31"]);
    expect(computeGoalPreset("week", wed)).toEqual(["2026-12-07", "2026-12-13"]);
    expect(computeGoalPreset("30d", wed)).toEqual(["2026-12-08", "2027-01-06"]);
    expect(computeGoalPreset("90d", wed)).toEqual(["2026-12-08", "2027-03-07"]);
  });

  it("detects matching presets", () => {
    const [s, e] = computeGoalPreset("quarter", wed);
    expect(detectGoalPreset(s, e, wed)).toBe("quarter");
    expect(detectGoalPreset("2026-01-02", "2026-12-31", wed)).toBeNull();
  });

  it("counts inclusive days and rejects reversed or invalid dates", () => {
    expect(inclusiveDays("2026-12-08", "2026-12-08")).toBe(1);
    expect(inclusiveDays("2026-12-08", "2027-01-06")).toBe(30);
    expect(inclusiveDays("2026-01-01", "2026-12-31")).toBe(365);
    expect(inclusiveDays("2026-12-10", "2026-12-08")).toBe(0);
    expect(inclusiveDays("bad", "2026-12-08")).toBe(0);
  });

  it("formats goal date ranges cleanly", () => {
    expect(formatGoalDateRange("2026-01-01", "2026-12-31")).toBe("Jan 1 – Dec 31, 2026");
    expect(formatGoalDateRange("2026-12-01", "2027-02-28")).toBe("Dec 1, 2026 – Feb 28, 2027");
    expect(formatGoalDateRange("2026-05-12", "2026-05-12")).toBe("May 12, 2026");
  });

  it("renews past date ranges to start today while preserving duration", () => {
    expect(renewedDateRange("2026-10-01", "2026-10-30", wed)).toEqual(["2026-12-08", "2027-01-06"]);
    expect(renewedDateRange("2026-12-01", "2026-12-31", wed)).toEqual(["2026-12-01", "2026-12-31"]);
  });

  it("has valid starter templates", () => {
    expect(GOAL_TEMPLATES.length).toBeGreaterThanOrEqual(4);
    for (const t of GOAL_TEMPLATES) {
      expect(t.title.length).toBeGreaterThan(0);
      expect(t.target).toBeGreaterThan(0);
      const [s, e] = computeGoalPreset(t.preset, wed);
      expect(inclusiveDays(s, e)).toBeGreaterThan(0);
    }
  });
});
