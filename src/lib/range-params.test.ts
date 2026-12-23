import { describe, expect, it } from "vitest";
import { eachDayKey } from "./dates";
import { customRange, formatKeyRange, previousRange, resolveRange } from "./range-params";

const tz = "UTC";
// Thursday 12 Nov 2026, noon.
const now = new Date("2026-11-12T12:00:00Z");

describe("resolveRange", () => {
  it("steps weeks back with offset and labels them", () => {
    const r = resolveRange({ range: "week", offset: "-1" }, tz, "week", now);
    expect(r.from.toISOString()).toBe("2026-11-02T00:00:00.000Z");
    expect(r.to.toISOString()).toBe("2026-11-09T00:00:00.000Z");
    expect(r.label).toBe("Last week");
    expect(r.offset).toBe(-1);
  });

  it("never steps into the future or past the cap", () => {
    expect(resolveRange({ range: "month", offset: "3" }, tz, "week", now).offset).toBe(0);
    expect(resolveRange({ range: "week", offset: "-99999" }, tz, "week", now).offset).toBe(-520);
    expect(resolveRange({ range: "all", offset: "-2" }, tz, "week", now).offset).toBe(0);
  });

  it("names whole months and years", () => {
    expect(resolveRange({ range: "month", offset: "-2" }, tz, "week", now).label).toBe("September 2026");
    expect(resolveRange({ range: "year", offset: "-1" }, tz, "week", now).label).toBe("2025");
  });

  it("steps months on the member's calendar early on the 1st", () => {
    // 1 Dec 08:00 in Tokyo is still 30 Nov in UTC; "previous" must be November, not October.
    const early = new Date("2026-11-30T23:00:00Z");
    expect(resolveRange({ range: "month", offset: "-1" }, "Asia/Tokyo", "week", early).label).toBe("November 2026");
    // 31 Oct 20:00 in New York is already 1 Nov in UTC; "previous" must be September.
    const late = new Date("2026-11-01T00:00:00Z");
    expect(resolveRange({ range: "month", offset: "-1" }, "America/New_York", "week", late).label).toBe("September 2026");
  });

  it("falls back on garbage", () => {
    const r = resolveRange({ range: "nope", offset: "abc" }, tz, "month", now);
    expect(r.preset).toBe("month");
    expect(r.offset).toBe(0);
  });
});

describe("previousRange", () => {
  it("compares a week in progress with the same stretch of last week", () => {
    const params = { range: "week" };
    const r = resolveRange(params, tz, "week", now);
    const p = previousRange(r, params, tz, now)!;
    expect(p.from.toISOString()).toBe("2026-11-02T00:00:00.000Z");
    // Mon 00:00 -> Thu 12:00 is 3.5 days.
    expect(p.to.toISOString()).toBe("2026-11-05T12:00:00.000Z");
    expect(p.noun).toBe("this point last week");
  });

  it("compares a finished week with the whole week before", () => {
    const params = { range: "week", offset: "-1" };
    const r = resolveRange(params, tz, "week", now);
    const p = previousRange(r, params, tz, now)!;
    expect(p.from.toISOString()).toBe("2026-10-26T00:00:00.000Z");
    expect(p.to.toISOString()).toBe("2026-11-02T00:00:00.000Z");
    expect(p.noun).toBe("the week before");
  });

  it("uses an equal-length window before a custom range", () => {
    const params = { range: "custom", from: "2026-10-10", to: "2026-10-19" };
    const r = resolveRange(params, tz, "week", now);
    const p = previousRange(r, params, tz, now)!;
    expect(p.from.toISOString()).toBe("2026-09-30T00:00:00.000Z");
    expect(p.to.toISOString()).toBe("2026-10-10T00:00:00.000Z");
  });

  it("has nothing to compare all time with", () => {
    const params = { range: "all" };
    expect(previousRange(resolveRange(params, tz, "week", now), params, tz, now)).toBeNull();
  });
});

describe("formatKeyRange", () => {
  it("keeps it short within a month and year", () => {
    expect(formatKeyRange("2026-11-02", "2026-11-08", "2026-11-12")).toBe("Nov 2 – 8");
    expect(formatKeyRange("2026-10-26", "2026-11-01", "2026-11-12")).toBe("Oct 26 – Nov 1");
    expect(formatKeyRange("2025-12-29", "2026-01-04", "2026-11-12")).toBe("Dec 29, 2025 – Jan 4, 2026");
  });
});

describe("customRange", () => {
  it("takes a pair of days, both included", () => {
    expect(customRange("2026-11-01", "2026-11-12", tz, now)).toMatchObject({ from: new Date("2026-11-01"), to: new Date("2026-11-13"), fromKey: "2026-11-01", toKey: "2026-11-12" });
    for (const [from, to] of [["2026-11-12", "2026-11-01"], ["2026-11-01", undefined], ["", ""], ["x", "2026-11-01"], ["1990-01-01", "1999-12-31"]]) expect(customRange(from, to, tz, now)).toBeNull();
  });

  it("stays within the years a log can have, whatever the address says", () => {
    const longest = customRange("0001-01-01", "9999-12-31", tz, now)!;
    expect([longest.fromKey, longest.toKey]).toEqual(["2000-01-01", "2027-12-31"]);
    expect(eachDayKey(longest.from, longest.to, tz)).toHaveLength(28 * 365 + 7);
    expect(resolveRange({ range: "custom", from: "0001-01-01", to: "9999-12-31" }, tz, "week", now)).toMatchObject({ preset: "custom", ...longest });
  });
});
