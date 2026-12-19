import { describe, expect, it } from "vitest";
import { dayKey } from "./dates";
import { previousRange, resolveRange } from "./range-params";

const now = new Date("2026-12-19T03:00:00Z");
const keys = (r: { from: Date; to: Date }) => [dayKey(r.from, "UTC"), dayKey(new Date(r.to.getTime() - 1), "UTC")];

describe("rolling month ranges", () => {
  it("run from the day after the same date months back through today", () => {
    expect(keys(resolveRange({ range: "1m" }, "UTC", "week", now))).toEqual(["2026-11-20", "2026-12-19"]);
    expect(keys(resolveRange({ range: "3m" }, "UTC", "week", now))).toEqual(["2026-09-20", "2026-12-19"]);
    expect(keys(resolveRange({ range: "6m" }, "UTC", "week", now))).toEqual(["2026-06-20", "2026-12-19"]);
  });

  it("step back by their own length and compare with the window before", () => {
    const back = resolveRange({ range: "3m", offset: "-1" }, "UTC", "week", now);
    expect(keys(back)).toEqual(["2026-06-20", "2026-09-19"]);
    const r = resolveRange({ range: "6m" }, "UTC", "week", now);
    expect(previousRange(r, { range: "6m" }, "UTC", now)?.noun).toBe("the 6 months before");
  });
});
