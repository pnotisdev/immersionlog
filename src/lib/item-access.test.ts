import { describe, expect, it } from "vitest";
import { canEditItemTotal, httpsUrl, isOthersManualItem } from "./item-access";

const me = "user-a";
const other = "user-b";

describe("isOthersManualItem", () => {
  it("only flags manual items someone else created", () => {
    expect(isOthersManualItem({ source: "manual", createdBy: other }, me)).toBe(true);
    expect(isOthersManualItem({ source: "manual", createdBy: me }, me)).toBe(false);
    expect(isOthersManualItem({ source: "anilist", createdBy: other }, me)).toBe(false);
    expect(isOthersManualItem({ source: "anilist", createdBy: null }, me)).toBe(false);
  });
});

describe("canEditItemTotal", () => {
  it("lets the creator of a manual item always set its length", () => {
    expect(canEditItemTotal({ source: "manual", createdBy: me, totalAmount: 12 }, me)).toBe(true);
  });
  it("never lets anyone else touch a manual item", () => {
    expect(canEditItemTotal({ source: "manual", createdBy: other, totalAmount: null }, me)).toBe(false);
  });
  it("lets anyone fill in a shared item's missing length, but not rewrite a known one", () => {
    expect(canEditItemTotal({ source: "anilist", createdBy: null, totalAmount: null }, me)).toBe(true);
    expect(canEditItemTotal({ source: "anilist", createdBy: null, totalAmount: 28 }, me)).toBe(false);
  });
});

describe("httpsUrl", () => {
  it("accepts https and rejects every other scheme", () => {
    expect(httpsUrl.safeParse("https://example.com/a.jpg").success).toBe(true);
    for (const bad of ["http://example.com/a.jpg", "javascript:alert(1)", "data:image/png;base64,AAAA", "ftp://x/y", "not a url"]) {
      expect(httpsUrl.safeParse(bad).success).toBe(false);
    }
  });
});
