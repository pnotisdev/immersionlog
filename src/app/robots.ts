import type { MetadataRoute } from "next";
import { getSiteUrl } from "@/lib/site";

/**
 * Crawling is blocked only where it's pure waste: the signed-in app (anonymous
 * requests get a 307 to /login from src/proxy.ts), token-only pages, and /api. Not
 * blocked, on purpose:
 * - /u/… profiles and reports are noindexed in their metadata instead. A robots.txt
 *   block would stop crawlers from seeing that noindex, and X/Twitter's card fetcher
 *   honours robots.txt, so shared profile links would lose their preview image.
 * - /media/… sends anonymous visitors (and crawlers) to the public /titles/… page.
 *
 * Keep the list in sync with PRIVATE_PREFIXES in src/proxy.ts.
 */
const DISALLOWED_APP_ROUTES = [
  "/dashboard",
  "/library",
  "/discover",
  "/community",
  "/ranking",
  "/clubs",
  "/members",
  "/log",
  "/goals",
  "/settings",
  "/stats",
  "/texthooker",
  "/admin",
];

const DISALLOW = [...DISALLOWED_APP_ROUTES, "/forgot-password", "/reset-password", "/api/", "/umami"];

const AI_CRAWLERS = [
  "OAI-SearchBot",
  "ChatGPT-User",
  "PerplexityBot",
  "ClaudeBot",
  "Applebot-Extended",
  "Google-Extended",
];

// Aggressive training/scraping bots that hammer dynamic & image routes without
// driving user search clicks (unlike OAI-SearchBot / PerplexityBot / Googlebot).
const BLOCKED_SCRAPERS = [
  "meta-externalagent",
  "GPTBot",
  "Bytespider",
  "Amazonbot",
  "MJ12bot",
  "DotBot",
  "PetalBot",
  "BLEXBot",
  "DataForSeoBot",
];

// SEO audit crawlers stay welcome on content pages, at a polite pace, without
// crawling proxied cover thumbnails or noindexed profile URLs.
const SEO_AUDIT_BOTS = ["AhrefsBot", "SemrushBot"];

export default function robots(): MetadataRoute.Robots {
  const base = getSiteUrl();
  return {
    rules: [
      { userAgent: "*", allow: "/", disallow: DISALLOW },
      ...AI_CRAWLERS.map((userAgent) => ({
        userAgent,
        allow: "/",
        disallow: DISALLOW,
      })),
      ...SEO_AUDIT_BOTS.map((userAgent) => ({
        userAgent,
        allow: "/",
        disallow: [...DISALLOW, "/_next/image", "/u/", "/media/"],
        crawlDelay: 10,
      })),
      ...BLOCKED_SCRAPERS.map((userAgent) => ({
        userAgent,
        disallow: "/",
      })),
    ],
    sitemap: `${base}/sitemap.xml`,
  };
}
