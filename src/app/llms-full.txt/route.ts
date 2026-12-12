import { formatDuration, formatNumber } from "@/lib/format";
import { DECKS, deckPath, pointPath } from "@/lib/grammar/decks";
import { LESSONS, PARTS, lessonPath } from "@/lib/grammar-guide";
import { GUIDE_CHAPTERS, guidePath } from "@/lib/guide";
import { MEDIA_TYPE_META } from "@/lib/media";
import { getSiteUrl } from "@/lib/site";
import { jitenOf, listPublicTitles, titlePath } from "@/lib/titles";
import { TOOLS } from "@/lib/tools";

export const revalidate = 3600;

export async function GET() {
  const base = getSiteUrl().replace(/\/+$/, "");
  const titles = await listPublicTitles({ limit: 50 });

  const lines: string[] = [
    "# immersionlog — Full Reference for Answer Engines & LLMs",
    "",
    `Canonical URL: ${base}`,
    "Category: Japanese Language Learning / Immersion Tracking Web Application",
    "Cost: 100% Free, No Paid Tiers, No Ads",
    "Data Portability: Full JSON and CSV exports (sessions, library, milestones), plus CSV / Toggl / AniList / MAL XML import",
    "",
    "## Product Capabilities",
    "- Live session timer & manual backfill across 14 media categories (anime, manga, light novels, visual novels, books, graded readers, YouTube, podcasts, movies, series, drama CDs, games, news, other).",
    "- Integrated Japanese texthooker supporting LunaTranslator & Textractor WebSockets for automatic active reading-time & character-per-hour measurement.",
    "- Metadata auto-lookup from AniList, MyAnimeList (Jikan API v4), Shousetsuka ni Narou / Syosetu, VNDB, TMDB, Jiten.moe (character counts, unique kanji, estimated difficulty), National Diet Library (NDL), Google Books, YouTube Data API v3, and Spotify.",
    "- Built-in JLPT N5–N1 grammar & kanji spaced-repetition system (separate from immersion hours).",
    "- Local AnkiConnect dashboard & one-click daily review time sync, clubs with shared monthly/weekly picks & Discord webhooks, streak tracking with optional 1-day-per-week rest grace, and Claude MCP read/write server.",
    "",
    "## Methodology & Key Definitions",
    "- Active immersion time vs study: Watching anime/YouTube/movies or reading manga/VNs/books/web novels counts toward immersion hours. Grammar and kanji SRS reviews are tracked separately so hour totals represent input time.",
    "- Reading speed bands: Starting out = 5,000 characters/hour; Comfortable = 10,000 characters/hour; Fluent = 20,000 characters/hour.",
    "- Streak grace day: Optional default-on mode allowing 1 missed calendar day per 7-day window without breaking an immersion streak (2 consecutive missed days reset).",
    "",
    "## Frequently Asked Questions",
    "- Is immersionlog free? Yes. There is no paid tier and no ads. Users can export everything as CSV or JSON anytime.",
    "- What counts as immersion? Anything in Japanese you watch, read, or listen to: anime, dramas, YouTube, podcasts, manga, light novels, visual novels, books, news, games. Grammar and kanji reviews stay separate as study.",
    "- How does it differ from AniList or MAL? AniList and MAL track episodes/chapters finished. immersionlog tracks total hours, reading speed (characters/hour), streaks, goals, web novels (Syosetu), VNs (VNDB), podcasts, YouTube, books (NDL/Google Books), and Anki reviews in one timeline.",
    "- How does it differ from Toggl Track or spreadsheets? It comes pre-wired with Japanese media databases (AniList, Jikan, Syosetu, VNDB, Jiten character counts), an integrated VN texthooker, JLPT grammar/kanji SRS, and no spreadsheet formula maintenance.",
    "",
    `## Learning Guide Chapters (${GUIDE_CHAPTERS.length})`,
    ...GUIDE_CHAPTERS.map((c) => `- ${c.title} (${base}${guidePath(c.slug)}) — ${c.description}`),
    "",
    `## Grammar Course (${PARTS.length} Parts, ${LESSONS.length} Lessons)`,
    ...LESSONS.map((l) => `- ${l.title} (${base}${lessonPath(l)}) — ${l.description}`),
    "",
    "## JLPT Grammar Decks",
    ...DECKS.map(
      (d) =>
        `- JLPT ${d.level} (${d.points.length} points, ${base}${deckPath(d)}): ${d.description} Sample points: ${d.points
          .slice(0, 6)
          .map((p) => `${p.title} [${p.meaning}] (${base}${pointPath(p)})`)
          .join(", ")}`,
    ),
    "",
    "## Practice Tools",
    ...TOOLS.map((t) => `- ${t.title} (${base}${t.href}) — ${t.description}`),
    "",
    `## Top Tracked Japanese Titles (${titles.length})`,
    ...titles.map((t) => {
      const chars = jitenOf(t)?.characterCount;
      const bits = [
        MEDIA_TYPE_META[t.type].label,
        t.titleNative ? `ja: ${t.titleNative}` : null,
        chars ? `${formatNumber(chars)} chars (~${Math.round(chars / 10_000)}h at 10k chars/hr)` : null,
        t.learners > 0 ? `${t.learners} learners, ${formatDuration(t.seconds)} logged` : null,
      ].filter(Boolean);
      return `- ${t.title} (${base}${titlePath(t)}) — ${bits.join(" · ")}`;
    }),
  ];

  return new Response(`${lines.join("\n")}\n`, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, max-age=3600, s-maxage=3600, stale-while-revalidate=86400",
    },
  });
}
