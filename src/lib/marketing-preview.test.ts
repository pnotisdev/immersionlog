import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/sources/browse", () => ({ getShelves: async () => [] }));

const { buildLandingDemo, buildShelf } = await import("./marketing-preview");

describe("buildLandingDemo", () => {
  it("still renders when the cover shelves are unavailable", () => {
    const demo = buildLandingDemo([], new Date("2026-11-12T15:00:00Z"));
    expect(demo.timer.title.length).toBeGreaterThan(0);
    expect(demo.report.total).toBeGreaterThan(0);
    expect(demo.week).toHaveLength(7);
    expect(buildShelf([], 6)).toEqual([]);
  });

  it("is deterministic for the same moment", () => {
    const now = new Date("2026-11-12T15:00:00Z");
    expect(buildLandingDemo([], now).report.total).toBe(buildLandingDemo([], now).report.total);
  });
});
