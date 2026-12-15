import { describe, expect, it } from "vitest";
import {
  dayEnd,
  dayKey,
  dayStart,
  eachDayKey,
  fromLocalInputValue,
  isValidTimeZone,
  presetRange,
  safeTimeZone,
  toLocalInputValue,
  yearRange,
} from "./dates";

describe("timezone validation and safe date helpers", () => {
  it("validates IANA timezones and rejects abbreviations or invalid zones", () => {
    for (const tz of ["UTC", "Asia/Seoul", "Europe/Berlin", "Asia/Calcutta", "America/New_York", "Asia/Seoul "]) {
      expect(isValidTimeZone(tz)).toBe(true);
    }
    for (const bad of ["", "   ", "KST", "UTC+9", "Seoul", "Invalid/Zone"]) {
      expect(isValidTimeZone(bad)).toBe(false);
    }
  });

  it("normalizes timezones with safeTimeZone", () => {
    expect(safeTimeZone("Asia/Seoul ")).toBe("Asia/Seoul");
    expect(safeTimeZone("UTC")).toBe("UTC");
    expect(safeTimeZone("KST")).toBe("UTC");
    expect(safeTimeZone("UTC+9")).toBe("UTC");
    expect(safeTimeZone("")).toBe("UTC");
    expect(safeTimeZone(null)).toBe("UTC");
    expect(safeTimeZone(undefined)).toBe("UTC");
  });

  it("never produces Invalid Date or throws when given bad timezones", () => {
    const sample = new Date("2026-12-15T10:00:00Z");
    const zones = ["KST", "UTC+9", "", "Asia/Seoul ", "Europe/Berlin"];

    for (const tz of zones) {
      const key = dayKey(sample, tz);
      expect(key).toMatch(/^\d{4}-\d{2}-\d{2}$/);

      const start = dayStart(key, tz);
      const end = dayEnd(key, tz);
      expect(Number.isNaN(start.getTime())).toBe(false);
      expect(Number.isNaN(end.getTime())).toBe(false);
      expect(end.getTime()).toBeGreaterThan(start.getTime());

      for (const preset of ["today", "week", "month", "year", "7d", "30d", "365d", "all"] as const) {
        const range = presetRange(preset, tz, sample);
        expect(Number.isNaN(range.from.getTime())).toBe(false);
        expect(Number.isNaN(range.to.getTime())).toBe(false);
      }

      const yr = yearRange(2026, tz);
      expect(Number.isNaN(yr.from.getTime())).toBe(false);
      expect(Number.isNaN(yr.to.getTime())).toBe(false);

      const keys = eachDayKey(start, end, tz);
      expect(keys).toContain(key);

      const localVal = toLocalInputValue(sample, tz);
      expect(localVal).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
      const parsed = fromLocalInputValue(localVal, tz);
      expect(Number.isNaN(parsed.getTime())).toBe(false);
    }
  });
});
