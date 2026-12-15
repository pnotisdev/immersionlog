import { DECKS, deckPath } from "@/lib/grammar/decks";
import { LESSONS, PARTS, lessonPath } from "@/lib/grammar-guide";
import { GUIDE_CHAPTERS, guidePath } from "@/lib/guide";
import { getSiteUrl } from "@/lib/site";
import { TOOLS } from "@/lib/tools";

export const revalidate = 3600;

export async function GET() {
  const base = getSiteUrl().replace(/\/+$/, "");

  const lines: string[] = [
    "# immersionlog",
    "",
    "> A free, ad-free Japanese immersion tracker for anime, manga, light novels, visual novels, books, YouTube, podcasts, and games — combining session timing, reading speed (characters/hour), JLPT N5–N1 grammar & kanji spaced repetition, local AnkiConnect sync, a texthooker, a browser extension, and a Claude MCP server.",
    "",
    `- Canonical site: ${base}`,
    `- Full machine-readable reference: ${base}/llms-full.txt`,
    `- Pricing: 100% free (no paid tier, no ads, full CSV & JSON export anytime)`,
    `- Metadata & import sources: AniList, MyAnimeList (Jikan API v4 & XML export), Shousetsuka ni Narou (Syosetu API), VNDB, TMDB, Jiten.moe (character counts & difficulty), NDL Search (National Diet Library), Google Books, YouTube (Data API v3 & oEmbed), Spotify Podcasts, CSV / Toggl Track`,
    "",
    "## Core Pages",
    `- [Home](${base}/): Product overview, interactive live timer demo, community leaderboard preview, and FAQ`,
    `- [How immersionlog compares](${base}/compare): Comparison vs spreadsheets, Toggl Track, AniList/MAL, and JPDB/Jiten, plus immersion tracking methodology`,
    `- [Japanese titles catalog](${base}/titles): Community-tracked anime, manga, visual novels, light novels, and books with Japanese character counts and reading time estimates`,
    `- [Japanese learning guide](${base}/guide): Complete guide from kana and Anki to comprehensible input and reading novels`,
    `- [Japanese grammar course](${base}/grammar-guide): ${LESSONS.length}-lesson step-by-step course (${PARTS.length} parts) with glossed examples`,
    `- [Practice tools](${base}/tools): Free kana quiz, 26-form conjugation drill, N5–N1 grammar reference, and Japanese reading speed test`,
    "",
    "## Japanese Learning Guide",
    ...GUIDE_CHAPTERS.map((c) => `- [${c.title}](${base}${guidePath(c.slug)}): ${c.description}`),
    "",
    "## Grammar Course & JLPT Decks",
    ...PARTS.map((p) => `- [${p.title}](${base}${lessonPath(p.lessons[0])}): ${p.blurb}`),
    ...DECKS.map(
      (d) =>
        `- [JLPT ${d.level} grammar list (${d.points.length} points)](${base}${deckPath(d)}): ${d.description}`,
    ),
    "",
    "## Free Practice Tools",
    ...TOOLS.map((t) => `- [${t.title}](${base}${t.href}): ${t.description}`),
    "",
    "## Optional Integrations",
    `- Browser extension: Auto-tracks active tabs on YouTube, Netflix, Syosetu, Kakuyomu, ッツ Reader, Mokuro, MangaDex, asbplayer, and Jimaku`,
    `- Local AnkiConnect: Syncs daily Anki reviews, study time, due cards, and mature cards from Anki Desktop (127.0.0.1:8765)`,
    `- Claude / MCP connector (${base}/api/mcp): OAuth 2.1 + PKCE MCP server that lets an AI assistant recommend what to watch or read next from your level, reading speed and library (get_learner_profile, get_recommendations, search_discover, get_title_details, compare_titles, build_immersion_ladder), with read tools for stats, goals and study, and optional write tools (log_session, start_timer, stop_timer, pause_timer, resume_timer)`,
  ];

  return new Response(`${lines.join("\n")}\n`, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, max-age=3600, s-maxage=3600, stale-while-revalidate=86400",
    },
  });
}
