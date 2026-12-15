import type { Metadata } from "next";
import Link from "next/link";
import { absoluteUrl, breadcrumbs, JsonLd } from "@/lib/seo";
import { Panel } from "@/components/layout/panel";

const PATH = "/compare";
const TITLE = "immersionlog vs Toggl, Spreadsheets, AniList & JPDB";
const HEADING = "immersionlog vs spreadsheets, Toggl, AniList & JPDB";
const DESCRIPTION =
  "An honest, feature-by-feature comparison of immersionlog against custom spreadsheets, Toggl Track, AniList / MyAnimeList, and JPDB / Jiten, plus how immersionlog measures reading speed and immersion time.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: PATH },
  openGraph: { title: `${TITLE} · immersionlog`, description: DESCRIPTION, url: PATH },
};

const ROWS: { feature: string; ilog: string; sheets: string; toggl: string; anilist: string; jpdb: string }[] = [
  {
    feature: "Live timer & manual session backfill",
    ilog: "Yes (built-in)",
    sheets: "Manual only",
    toggl: "Yes",
    anilist: "No (counts eps/vols only)",
    jpdb: "No",
  },
  {
    feature: "Anime, manga, LN, VN, books, YouTube, podcasts",
    ilog: "Yes (14 media types)",
    sheets: "Custom setup",
    toggl: "Tags only",
    anilist: "Anime, manga & LN only",
    jpdb: "Books, VNs & anime decks",
  },
  {
    feature: "Auto-import by search or link",
    ilog: "AniList, MAL (Jikan), Syosetu, VNDB, TMDB, Jiten, NDL, YouTube, Spotify",
    sheets: "No",
    toggl: "No",
    anilist: "AniList catalog only",
    jpdb: "JPDB catalog only",
  },
  {
    feature: "Reading speed (characters / hour)",
    ilog: "Automatic from sessions & texthooker",
    sheets: "Formula setup",
    toggl: "No",
    anilist: "No",
    jpdb: "No",
  },
  {
    feature: "Browser extension, mpv & YouTube caption difficulty",
    ilog: "Built-in extension, mpv Lua & transcript analyzer",
    sheets: "No",
    toggl: "Idle browser extension only",
    anilist: "Third-party scrobblers (anime only)",
    jpdb: "No",
  },
  {
    feature: "VN texthooker (LunaTranslator / Textractor)",
    ilog: "Built-in WebSocket page",
    sheets: "Separate tool + copy/paste",
    toggl: "No",
    anilist: "No",
    jpdb: "No",
  },
  {
    feature: "Local AnkiConnect sync",
    ilog: "Built-in review & study-time sync",
    sheets: "Manual or custom scripts",
    toggl: "No",
    anilist: "No",
    jpdb: "Separate SRS",
  },
  {
    feature: "JLPT N5-N1 grammar & kanji SRS",
    ilog: "Built-in (kept separate from hours)",
    sheets: "No",
    toggl: "No",
    anilist: "No",
    jpdb: "Vocab & kanji SRS",
  },
  {
    feature: "Full JSON backup & restore",
    ilog: "One-click JSON download + full restore",
    sheets: "Spreadsheet copy",
    toggl: "CSV export only",
    anilist: "XML export",
    jpdb: "Partial export",
  },
  {
    feature: "History & library imports",
    ilog: "CSV, Toggl, AniList, MyAnimeList & Discord exports",
    sheets: "CSV / paste",
    toggl: "CSV import",
    anilist: "MAL XML import",
    jpdb: "Anki / list import",
  },
  {
    feature: "Pricing",
    ilog: "100% free, no ads",
    sheets: "Free",
    toggl: "Freemium (paid tiers)",
    anilist: "Free / supporter",
    jpdb: "Free / Patreon",
  },
];

const COMPARE_FAQ: { q: string; a: string }[] = [
  {
    q: "Should I switch from a spreadsheet or Toggl Track to immersionlog?",
    a: "If you already log immersion in Toggl Track Detailed CSV, a Google Sheet, or a Discord bot export, you can import your history into immersionlog in under a minute from Library or Settings, and import your AniList or MyAnimeList library alongside it.",
  },
  {
    q: "How does immersionlog work with Anki, rather than replacing it?",
    a: "immersionlog does not replace Anki for sentence mining. Instead, its Local AnkiConnect card reads your daily Anki reviews, mature card count (21d+), due queue, and review time directly in your browser so you can log your review time into one timeline.",
  },
  {
    q: "What makes immersionlog different from AniList or MyAnimeList for language learning?",
    a: "AniList and MAL answer 'which episode am I on?' across anime and manga. immersionlog measures total Japanese input hours, characters read per hour, visual novels (VNDB + texthooker), web novels (Syosetu), Japanese books (NDL Search), podcasts, YouTube, and streak consistency.",
  },
  {
    q: "How does immersionlog calculate reading speed and time-to-finish estimates?",
    a: "When a reading session includes a character count (logged manually or captured by the texthooker), Reports computes your live characters-per-hour pace. Public title pages combine Jiten.moe character counts with three benchmark bands: 5,000 chars/hr (starting out), 10,000 chars/hr (comfortable), and 20,000 chars/hr (fluent).",
  },
];

export default function ComparePage() {
  return (
    <article className="mx-auto grid max-w-5xl gap-10">
      <JsonLd
        data={[
          {
            "@context": "https://schema.org",
            "@type": "WebPage",
            name: TITLE,
            description: DESCRIPTION,
            url: absoluteUrl(PATH),
            inLanguage: "en",
          },
          {
            "@context": "https://schema.org",
            "@type": "FAQPage",
            mainEntity: COMPARE_FAQ.map((f) => ({
              "@type": "Question",
              name: f.q,
              acceptedAnswer: { "@type": "Answer", text: f.a },
            })),
          },
          breadcrumbs([
            { name: "immersionlog", path: "/" },
            { name: "How it compares", path: PATH },
          ]),
        ]}
      />

      <header className="max-w-3xl">
        <p className="section-label mb-2">Comparison &amp; methodology</p>
        <h1 className="font-editorial text-3xl font-medium tracking-tight sm:text-4xl">{HEADING}</h1>
        <p className="mt-3 text-base leading-relaxed text-muted-foreground">
          Most Japanese learners start with a notebook, a Google Sheet, Toggl Track, or AniList. Here is where immersionlog overlaps with those tools, where it differs, and how it measures immersion time.
        </p>
      </header>

      <div className="overflow-x-auto rounded-lg border border-border bg-surface">
        <table className="w-full min-w-[760px] text-left text-sm">
          <thead>
            <tr className="border-b border-border bg-surface-2/60 text-xs text-muted-foreground">
              <th className="px-4 py-3 font-medium">Capability</th>
              <th className="px-4 py-3 font-semibold text-foreground">immersionlog</th>
              <th className="px-4 py-3 font-medium">Spreadsheets</th>
              <th className="px-4 py-3 font-medium">Toggl Track</th>
              <th className="px-4 py-3 font-medium">AniList / MAL</th>
              <th className="px-4 py-3 font-medium">JPDB / Jiten</th>
            </tr>
          </thead>
          <tbody>
            {ROWS.map((row) => (
              <tr key={row.feature} className="border-t border-border align-top">
                <th scope="row" className="px-4 py-3 font-medium text-foreground">
                  {row.feature}
                </th>
                <td className="px-4 py-3 font-medium text-primary">{row.ilog}</td>
                <td className="px-4 py-3 text-muted-foreground">{row.sheets}</td>
                <td className="px-4 py-3 text-muted-foreground">{row.toggl}</td>
                <td className="px-4 py-3 text-muted-foreground">{row.anilist}</td>
                <td className="px-4 py-3 text-muted-foreground">{row.jpdb}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <section className="grid gap-4 md:grid-cols-3">
        <Panel title="Active input vs study">
          <p className="text-sm leading-relaxed text-muted-foreground">
            Watching anime, YouTube, or podcasts and reading manga, visual novels, Syosetu web novels, or books count directly toward immersion hours. Built-in JLPT grammar and kanji reviews stay separated as study so your immersion hour totals stay honest.
          </p>
        </Panel>
        <Panel title="Reading speed benchmarks">
          <p className="text-sm leading-relaxed text-muted-foreground">
            Log characters alongside reading sessions or connect the WebSocket texthooker while reading visual novels. On title pages, benchmark estimates use 5,000 chars/hr (starting out), 10,000 chars/hr (comfortable), and 20,000 chars/hr (fluent).
          </p>
        </Panel>
        <Panel title="Sustainable streaks & imports">
          <p className="text-sm leading-relaxed text-muted-foreground">
            Streaks allow one optional rest day per 7-day window without resetting progress, and two consecutive missed days break a streak. Existing AniList lists, MyAnimeList XML exports, and Toggl / CSV logs can be imported in one click.
          </p>
        </Panel>
      </section>

      <section className="max-w-3xl">
        <h2 className="text-xl font-semibold">Frequently asked questions</h2>
        <dl className="mt-4 grid gap-5 rounded-lg border border-border bg-surface p-5 text-sm">
          {COMPARE_FAQ.map((f) => (
            <div key={f.q}>
              <dt className="font-medium text-foreground">{f.q}</dt>
              <dd className="mt-1 leading-relaxed text-muted-foreground">{f.a}</dd>
            </div>
          ))}
        </dl>
      </section>

      <Panel>
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-lg font-semibold">Ready to track your Japanese hours?</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Free, ad-free, and exportable as CSV or JSON anytime, with AniList, MyAnimeList, Syosetu, YouTube, and Toggl CSV import built in.
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            <Link
              href="/signup"
              className="inline-flex h-10 items-center rounded-sm bg-primary px-4 text-sm font-semibold text-primary-foreground hover:opacity-90"
            >
              Create free account
            </Link>
            <Link
              href="/titles"
              className="inline-flex h-10 items-center rounded-sm border border-border px-4 text-sm font-medium hover:bg-surface-2"
            >
              Browse Japanese titles
            </Link>
          </div>
        </div>
      </Panel>
    </article>
  );
}
