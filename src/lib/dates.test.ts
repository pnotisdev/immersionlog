import { describe, expect, it } from "vitest";
import {
  dayEnd,
  dayKey,
  dayStart,
  eachDayKey,
  fromLocalInputValue,
  isValidTimeZone,
  monthsBefore,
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

describe("dayEnd", () => {
  const H = 3_600_000;

  it("ends a day at the next local midnight, also when the clocks change", () => {
    const cases: [string, string, number][] = [
      ["America/New_York", "2026-03-08", 23], // clocks go forward
      ["America/New_York", "2026-11-01", 25], // clocks go back
      ["Europe/Stockholm", "2026-03-29", 23],
      ["Europe/Stockholm", "2026-10-25", 25],
      ["America/New_York", "2026-06-15", 24],
      ["Asia/Tokyo", "2026-03-08", 24],
    ];
    for (const [tz, key, hours] of cases) {
      const end = dayEnd(key, tz);
      expect(end.getTime() - dayStart(key, tz).getTime()).toBe(hours * H);
      expect(dayKey(end, tz)).not.toBe(key);
      expect(dayKey(new Date(end.getTime() - 1), tz)).toBe(key);
    }
  });

  it("rolls over months, years and leap days", () => {
    expect(dayEnd("2026-01-31", "UTC").toISOString()).toBe("2026-02-01T00:00:00.000Z");
    expect(dayEnd("2026-12-31", "Asia/Tokyo").toISOString()).toBe("2026-12-31T15:00:00.000Z");
    expect(dayEnd("2028-02-28", "UTC").toISOString()).toBe("2028-02-29T00:00:00.000Z");
    expect(dayEnd("2026-02-28", "UTC").toISOString()).toBe("2026-03-01T00:00:00.000Z");
  });
});

describe("monthsBefore", () => {
  it("counts months on the member's calendar, not the server's", () => {
    // 1 Nov 00:00 in Tokyo is still 31 Oct in UTC.
    const from = new Date("2026-10-31T15:00:00Z");
    expect(dayKey(monthsBefore(from, 1, "Asia/Tokyo"), "Asia/Tokyo")).toBe("2026-10-01");
    expect(monthsBefore(from, 1, "Asia/Tokyo").toISOString()).toBe("2026-09-30T15:00:00.000Z");
  });

  it("lands on the last day of a shorter month", () => {
    expect(dayKey(monthsBefore(new Date("2026-03-31T12:00:00Z"), 1, "UTC"), "UTC")).toBe("2026-02-28");
  });
});
