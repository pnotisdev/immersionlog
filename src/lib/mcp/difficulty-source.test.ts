import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const { describeDifficulty } = await import("./learner");

describe("describeDifficulty", () => {
  it("names Jiten as the source and the day its numbers were taken", () => {
    expect(describeDifficulty(1.583, null, "2026-12-18T04:10:00.000Z")).toMatchObject({ score: 1.58, source: "Jiten.moe estimate", as_of: "2026-12-18" });
    expect(describeDifficulty(1.48, null, new Date("2026-11-02T00:00:00Z"))?.as_of).toBe("2026-11-02");
  });

  it("leaves the date out when it isn't known, and returns nothing without a score", () => {
    expect(describeDifficulty(2, null)).not.toHaveProperty("as_of");
    expect(describeDifficulty(null, null, "2026-12-18")).toBeNull();
  });
});
