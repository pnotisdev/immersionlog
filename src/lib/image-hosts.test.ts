import { describe, expect, it } from "vitest";
import { matchesPattern, needsNoReferrer, REMOTE_IMAGE_PATTERNS, shouldBypassImageOptimizer } from "./image-hosts";

describe("image-hosts", () => {
  it("keeps Next remotePatterns within the 50-pattern cap and includes RanobeDB", () => {
    expect(REMOTE_IMAGE_PATTERNS.length).toBeLessThanOrEqual(50);
    expect(REMOTE_IMAGE_PATTERNS.some((p) => p.hostname === "images.ranobedb.org")).toBe(true);
  });

  it("matches exact hostnames and leading wildcard subdomains case-insensitively", () => {
    expect(matchesPattern("S4.AniList.co", "s4.anilist.co")).toBe(true);
    expect(matchesPattern("i.pximg.net", "*.pximg.net")).toBe(true);
    expect(matchesPattern("pximg.net", "*.pximg.net")).toBe(false);
    expect(matchesPattern("evilpximg.net", "*.pximg.net")).toBe(false);
  });

  it("optimizes allowed CDNs and static assets while bypassing blocked or unconfigured external hosts", () => {
    expect(shouldBypassImageOptimizer("https://s4.anilist.co/file/anilistcdn/media/anime/cover/medium/12815.jpg")).toBe(false);
    expect(shouldBypassImageOptimizer("https://cdn.jiten.moe/54632/cover.jpg")).toBe(false);
    expect(shouldBypassImageOptimizer("https://images.ranobedb.org/gGc40VBQkTZLdvyW.jpg")).toBe(false);
    expect(shouldBypassImageOptimizer("/images/hero-study.jpg")).toBe(false);

    expect(shouldBypassImageOptimizer("/api/banner/123")).toBe(true);
    expect(shouldBypassImageOptimizer("https://books.google.com/books/content?id=abc")).toBe(true);
    expect(shouldBypassImageOptimizer("https://t.vndb.org/cv/04/112304.jpg")).toBe(true);
    expect(shouldBypassImageOptimizer("https://i.pximg.net/img-original/img/1.jpg")).toBe(true);
    expect(shouldBypassImageOptimizer("https://uploads.mangadex.org/covers/a/b.jpg")).toBe(true);
    expect(shouldBypassImageOptimizer("https://unknown-cover-host.example/cover.png")).toBe(true);
    expect(shouldBypassImageOptimizer("http://s4.anilist.co/cover.jpg")).toBe(true);
    expect(shouldBypassImageOptimizer("not-a-url")).toBe(true);
    expect(shouldBypassImageOptimizer("   ")).toBe(true);
  });

  it("sets no-referrer on strict hotlink CDNs and unconfigured bypassed external hosts", () => {
    expect(needsNoReferrer("https://t.vndb.org/cv/04/112304.jpg")).toBe(true);
    expect(needsNoReferrer("https://i.pximg.net/img/1.jpg")).toBe(true);
    expect(needsNoReferrer("https://uploads.mangadex.org/covers/a/b.jpg")).toBe(true);
    expect(needsNoReferrer("https://pics.dmm.co.jp/mono/game/abc.jpg")).toBe(true);
    expect(needsNoReferrer("https://unknown-cover-host.example/cover.png")).toBe(true);

    expect(needsNoReferrer("https://s4.anilist.co/file/anilistcdn/media/anime/cover/medium/12815.jpg")).toBe(false);
    expect(needsNoReferrer("https://images.ranobedb.org/gGc40VBQkTZLdvyW.jpg")).toBe(false);
    expect(needsNoReferrer("/api/banner/123")).toBe(false);
    expect(needsNoReferrer("/images/hero-study.jpg")).toBe(false);
  });
});
