import { describe, expect, it } from "vitest";
import { shiftDayKey, shiftMonthKey, weekStartKey } from "./day-key";

describe("day keys", () => {
  it("moves over month, year and leap-day edges", () => {
    expect(shiftDayKey("2026-12-31", 1)).toBe("2027-01-01");
    expect(shiftDayKey("2028-03-01", -1)).toBe("2028-02-29");
    expect(shiftDayKey("2026-11-12", 0)).toBe("2026-11-12");
  });

  it("clamps to the last day of a shorter month", () => {
    expect(shiftMonthKey("2026-03-31", -1)).toBe("2026-02-28");
    expect(shiftMonthKey("2026-12-15", 1)).toBe("2027-01-15");
  });

  it("starts weeks on Monday", () => {
    expect(weekStartKey("2026-11-12")).toBe("2026-11-09"); // Thursday
    expect(weekStartKey("2026-11-15")).toBe("2026-11-09"); // Sunday
    expect(weekStartKey("2026-11-09")).toBe("2026-11-09"); // Monday
  });
});
