/**
 * Shared allowlist & safety helpers for external media images.
 * Plain TypeScript (no "use client", "server-only", or @/ imports) so both next.config.ts
 * and client/server components can share the exact same host rules.
 */
export const REMOTE_IMAGE_PATTERNS = [
  { protocol: "https", hostname: "s4.anilist.co" },
  { protocol: "https", hostname: "t.vndb.org" },
  { protocol: "https", hostname: "image.tmdb.org" },
  { protocol: "https", hostname: "books.google.com" },
  { protocol: "https", hostname: "cover.openbd.jp" }, // NDL Search books (covers via openBD)
  { protocol: "https", hostname: "api.dicebear.com" },
  { protocol: "https", hostname: "cdn.jiten.moe" },
  { protocol: "https", hostname: "images.ranobedb.org" }, // Light novel covers from RanobeDB / Jiten
  { protocol: "https", hostname: "images.igdb.com" }, // Backloggd
  { protocol: "https", hostname: "m.media-amazon.com" }, // Bookmeter (most covers)
  { protocol: "https", hostname: "img.bookmeter.com" }, // Bookmeter (user-registered books)
  { protocol: "https", hostname: "rimg.bookwalker.jp" },
  { protocol: "https", hostname: "c.bookwalker.jp" },
  { protocol: "https", hostname: "cmoa.akamaized.net" },
  { protocol: "https", hostname: "www.cmoa.jp" },
  { protocol: "https", hostname: "cdn-ak-img.shonenjumpplus.com" },
  { protocol: "https", hostname: "i.ytimg.com" }, // YouTube thumbnails
  { protocol: "https", hostname: "i.scdn.co" }, // Spotify podcast covers
  { protocol: "https", hostname: "cdn.myanimelist.net" }, // Jikan / MyAnimeList covers
  { protocol: "https", hostname: "img.dlsite.jp" }, // DLsite covers
  { protocol: "https", hostname: "uploads.mangadex.org" }, // MangaDex covers
  { protocol: "https", hostname: "*.pximg.net" }, // BOOTH & pixiv covers
  { protocol: "https", hostname: "embed.pixiv.net" },
  { protocol: "https", hostname: "melonbooks.akamaized.net" }, // Melonbooks covers
  { protocol: "https", hostname: "www.melonbooks.co.jp" },
  { protocol: "https", hostname: "ecdnimg.toranoana.jp" }, // Toranoana covers
  { protocol: "https", hostname: "ecs.toranoana.jp" },
  { protocol: "https", hostname: "pics.dmm.co.jp" }, // Erogamescape / DMM covers
  { protocol: "https", hostname: "erogamescape.dyndns.org" },
  { protocol: "https", hostname: "d1b14unh5d6w7g.cloudfront.net" }, // LearnNatively covers
  { protocol: "https", hostname: "images-na.ssl-images-amazon.com" },
  { protocol: "https", hostname: "learnnatively.com" },
  { protocol: "https", hostname: "d3t3ozftmdmh3i.cloudfront.net" },
  { protocol: "https", hostname: "d3ctxlq1ktw2nl.cloudfront.net" },
  { protocol: "https", hostname: "images.transistor.fm" },
  { protocol: "https", hostname: "cdn.rebuild.fm" },
  { protocol: "https", hostname: "storage.buzzsprout.com" },
  { protocol: "https", hostname: "megaphone.imgix.net" },
  { protocol: "https", hostname: "image.simplecastcdn.com" },
  { protocol: "https", hostname: "assets.pippa.io" },
  { protocol: "https", hostname: "pbcdn1.podbean.com" },
  { protocol: "https", hostname: "ssl-static.libsyn.com" },
  { protocol: "https", hostname: "artwork.captivate.fm" },
  { protocol: "https", hostname: "media.redcircle.com" },
  { protocol: "https", hostname: "is1-ssl.mzstatic.com" },
  { protocol: "https", hostname: "image.listen.style" },
  { protocol: "https", hostname: "cdn.stand.fm" },
  { protocol: "https", hostname: "substackcdn.com" },
] as const;

const EXPLICIT_BYPASS_PATTERNS = [
  "books.google.com",
  "t.vndb.org",
  "*.pximg.net",
  "uploads.mangadex.org",
] as const;

const NO_REFERRER_PATTERNS = [
  "t.vndb.org",
  "*.pximg.net",
  "uploads.mangadex.org",
  "pics.dmm.co.jp",
  "img.dlsite.jp",
  "melonbooks.akamaized.net",
  "www.melonbooks.co.jp",
  "ecdnimg.toranoana.jp",
  "ecs.toranoana.jp",
] as const;

export function matchesPattern(hostname: string, pattern: string): boolean {
  const host = hostname.toLowerCase();
  const pat = pattern.toLowerCase();
  if (pat.startsWith("*.")) {
    const suffix = pat.slice(2);
    return host.endsWith(`.${suffix}`);
  }
  return host === pat;
}

function parseHttpsUrl(src: string): URL | null {
  try {
    const url = new URL(src);
    return url.protocol === "https:" ? url : null;
  } catch {
    return null;
  }
}

/**
 * Returns true when Next.js `/_next/image` optimization should be bypassed:
 * - empty / invalid URLs, non-https URLs, or `/api/` endpoints
 * - hosts that block or rate-limit server-side optimizer fetches (Google Books, VNDB, Pixiv, MangaDex)
 * - any external hostname outside `REMOTE_IMAGE_PATTERNS` so unconfigured manual URLs render
 *   directly via `unoptimized` rather than throwing a runtime SSR/client exception.
 */
export function shouldBypassImageOptimizer(src: string): boolean {
  const trimmed = src.trim();
  if (!trimmed) return true;
  if (trimmed.startsWith("/")) return trimmed.startsWith("/api/");

  const parsed = parseHttpsUrl(trimmed);
  if (!parsed) return true;

  if (EXPLICIT_BYPASS_PATTERNS.some((pat) => matchesPattern(parsed.hostname, pat))) {
    return true;
  }
  return !REMOTE_IMAGE_PATTERNS.some((p) => matchesPattern(parsed.hostname, p.hostname));
}

export const isGoogleBooksImage = shouldBypassImageOptimizer;

export function isVndbImage(src: string): boolean {
  return src.includes("t.vndb.org/");
}

export function needsNoReferrer(src: string): boolean {
  const trimmed = src.trim();
  if (!trimmed || trimmed.startsWith("/")) return false;
  const parsed = parseHttpsUrl(trimmed);
  if (!parsed) return false;
  if (NO_REFERRER_PATTERNS.some((pat) => matchesPattern(parsed.hostname, pat))) {
    return true;
  }
  return shouldBypassImageOptimizer(trimmed);
}
