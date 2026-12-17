import type { MediaType } from "@/db/schema";
import { getSiteUrl } from "./site";

/**
 * JSON-LD for search engines. `<` is escaped so a title like "</script>" can't end the
 * tag early (the payload is data we got from third-party sources).
 */
export function JsonLd({ data }: { data: Record<string, unknown> | Record<string, unknown>[] }) {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, "\\u003c") }} />;
}

export function absoluteUrl(path: string): string {
  return `${getSiteUrl()}${path.startsWith("/") ? path : `/${path}`}`;
}

/** schema.org type closest to each medium. */
export const SCHEMA_TYPE: Record<MediaType, string> = {
  anime: "TVSeries",
  series: "TVSeries",
  movie: "Movie",
  manga: "Book",
  light_novel: "Book",
  book: "Book",
  graded_reader: "Book",
  visual_novel: "VideoGame",
  game: "VideoGame",
  vrchat: "VideoGame",
  podcast: "PodcastSeries",
  youtube: "CreativeWork",
  drama_cd: "CreativeWork",
  news: "CreativeWork",
  other: "CreativeWork",
  other_reading: "CreativeWork",
  other_listening: "CreativeWork",
};

export function breadcrumbs(items: { name: string; path: string }[]) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((it, i) => ({ "@type": "ListItem", position: i + 1, name: it.name, item: absoluteUrl(it.path) })),
  };
}

/** Site-wide identity, on the landing page. */
export function siteJsonLd() {
  const url = getSiteUrl();
  return [
    {
      "@context": "https://schema.org",
      "@type": "WebSite",
      name: "immersionlog",
      url,
      potentialAction: {
        "@type": "SearchAction",
        target: `${url}/titles?q={search_term_string}`,
        "query-input": "required name=search_term_string",
      },
    },
    {
      "@context": "https://schema.org",
      "@type": "Organization",
      name: "immersionlog",
      url,
      logo: `${url}/icon`,
      sameAs: ["https://github.com/pnotisdev/immersionlog"],
    },
    {
      "@context": "https://schema.org",
      "@type": "WebApplication",
      name: "immersionlog",
      url,
      applicationCategory: "EducationalApplication",
      operatingSystem: "Any",
      isAccessibleForFree: true,
      screenshot: `${url}/opengraph-image`,
      featureList: [
        "Immersion timer and manual logging across 14 Japanese media types",
        "Reading speed analytics in characters per hour",
        "Jiten.moe difficulty scores, character lengths, speech speed, and YouTube caption analysis",
        "Browser extension v2, mpv Lua script, and visual novel WebSocket texthooker",
        "Auto-import from AniList, MyAnimeList, Syosetu, VNDB, TMDB, Jiten.moe, YouTube, NDL, Google Books, and Spotify",
        "Local AnkiConnect daily review sync, JLPT N5-N1 grammar & kanji SRS, and Claude MCP connector",
      ],
      description:
        "A free tracker for Japanese immersion: time anime, manga, visual novels, books, web novels, YouTube and podcasts, and track your hours, characters read, reading speed, streaks and goals.",
      offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
      inLanguage: "en",
    },
  ];
}
