import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { formatDate, formatDuration, formatMonthYear } from "./format";

describe("formatDuration", () => {
  it("never shows a logged session as zero", () => {
    expect(formatDuration(0)).toBe("—");
    expect(formatDuration(30)).toBe("1m");
    expect(formatDuration(59, "ja")).toBe("1分");
    expect(formatDuration(119)).toBe("1m");
  });

  it("drops minutes from ten hours up and groups thousands", () => {
    expect(formatDuration(5400)).toBe("1h 30m");
    expect(formatDuration(3600)).toBe("1h");
    expect(formatDuration(3630)).toBe("1h");
    expect(formatDuration(37800)).toBe("10h");
    expect(formatDuration(1234 * 3600)).toBe("1,234h");
    expect(formatDuration(1234 * 3600, "ja")).toBe("1,234時間");
  });
});

describe("calendar dates", () => {
  const tz = process.env.TZ;
  beforeEach(() => {
    process.env.TZ = "America/Los_Angeles";
  });
  afterEach(() => {
    if (tz === undefined) delete process.env.TZ;
    else process.env.TZ = tz;
  });

  it("shows the day the key names, wherever the browser is", () => {
    expect(new Date("2026-01-01T00:00:00Z").getDate()).toBe(31); // the zone took effect
    expect(formatDate("2026-09-20")).toBe("Sep 20, 2026");
    expect(formatMonthYear("2026-01-05")).toBe("Jan 2026");
  });
});
