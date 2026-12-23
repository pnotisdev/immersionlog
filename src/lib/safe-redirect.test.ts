import { expect, it } from "vitest";
import { safeRedirect } from "./safe-redirect";

it("keeps paths on this site", () => {
  for (const path of ["/", "/dashboard", "/media/a?tab=log#notes", "/lists/%E6%97%A5%E6%9C%AC"]) expect(safeRedirect(path, "/x")).toBe(path);
});

it("falls back for anything a browser would take off the site", () => {
  for (const target of ["//evil.example", "/\\evil.example", "/\t/evil.example", "/\n/evil.example", "/./\\evil.example", "/.//evil.example", "/a/..//evil.example", "https://evil.example", "javascript:alert(1)", "evil", "", null, undefined]) {
    expect(safeRedirect(target, "/x"), String(target)).toBe("/x");
  }
});

it("gives the browser nothing that resolves elsewhere", () => {
  for (const target of ["/a\\b", "/%5Cevil.example", "/a//b", "/@evil.example", "/?next=//evil.example"]) {
    expect(new URL(safeRedirect(target, "/x"), "https://immersionlog.com").origin, target).toBe("https://immersionlog.com");
  }
});
