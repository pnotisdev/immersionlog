import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/db", () => ({ db: {} }));

const { bearerToken, hasBearer } = await import("./extension-keys");

const key = "ilx_" + "A".repeat(43);

describe("bearerToken", () => {
  it("accepts a well-formed extension key", () => {
    expect(bearerToken(new Headers({ authorization: `Bearer ${key}` }))).toBe(key);
  });
  it.each([
    ["no header", undefined],
    ["a cookie-style token", "Bearer abcdefghijklmnopqrstuvwxyz123456"],
    ["wrong prefix", `Bearer ilk_${"A".repeat(43)}`],
    ["too short", `Bearer ilx_${"A".repeat(42)}`],
    ["bad characters", `Bearer ilx_${"A".repeat(42)}*`],
    ["basic auth", `Basic ${key}`],
  ])("rejects %s", (_, value) => {
    const h = new Headers(value ? { authorization: value } : {});
    expect(bearerToken(h)).toBeNull();
  });
  it("still notices a bearer header it rejects, so it never falls back to cookies", () => {
    expect(hasBearer(new Headers({ authorization: "Bearer nonsense" }))).toBe(true);
    expect(hasBearer(new Headers({ cookie: "x=y" }))).toBe(false);
  });
});
