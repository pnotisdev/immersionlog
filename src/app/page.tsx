import Link from "next/link";
import type { ReactNode } from "react";
import { subDays } from "date-fns";
import type { Metadata } from "next";
import { BarChart3, ChevronRight, Download, Puzzle, Terminal } from "lucide-react";
import { formatDuration, formatNumber } from "@/lib/format";
import { buildHeatmapDays, buildLandingDemo, getPreviewShelves, pickPool, type LandingDemo } from "@/lib/marketing-preview";
import { getLeaderboard } from "@/lib/ranking-queries";
import { JsonLd, siteJsonLd } from "@/lib/seo";
import { getCommunityPulse } from "@/lib/social-queries";
import type { SearchResult } from "@/lib/sources/types";
import { cn } from "@/lib/utils";
import { Wordmark } from "@/components/layout/mark";
import { PublicMobileNav } from "@/components/layout/public-mobile-nav";
import { Poster } from "@/components/media/poster";
import { Mascot } from "@/components/layout/mascot";
import { InteractiveTrackerPreview } from "@/components/marketing/interactive-tracker-preview";
import { ReportChartPreview } from "@/components/marketing/report-preview";
import { ThemeToggle } from "@/components/marketing/theme-toggle";
import { Avatar } from "@/components/ranking/avatar";
import { Heatmap } from "@/components/stats/heatmap";

/*
 * The start page. Paper-and-ink palette (globals.css), one
 * typeface, and the product's own components as the visuals.
 */

export const metadata: Metadata = {
  // Absolute: the root layout's "%s · immersionlog" template would repeat the name.
  title: { absolute: "immersionlog: Japanese immersion tracker" },
  description:
    "A free tracker for Japanese immersion. Start a timer or log a session after the fact, across anime, manga, visual novels, books, YouTube and podcasts, and get your hours, characters read, streak, reports and a shared ranking.",
  alternates: { canonical: "/" },
};

const FAQ: { q: string; a: string }[] = [
  {
    q: "Is it free?",
    a: "Yes. There's no paid tier and no ads. You can export everything as CSV or JSON, or delete your account, whenever you want.",
  },
  {
    q: "What counts as immersion?",
    a: "Anything in Japanese you watch, read or listen to: anime, dramas, YouTube, podcasts, manga, light novels, visual novels, books, news, games. Grammar and kanji reviews are kept separate, as study.",
  },
  {
    q: "Do I have to use the timer?",
    a: "No. Most sessions are logged after the fact: switch the bar to Manual, pick the title and say how long. The timer is there for when you remember to start it, and you can move its start back if you didn't.",
  },
  {
    q: "Can it track reading speed?",
    a: "Log characters with a session, or let the texthooker count them while you play a visual novel, and Reports shows your characters per hour.",
  },
  {
    q: "Is my activity public?",
    a: "By default your profile and sessions show up in the feed and on the rankings. One switch in Settings takes you off the rankings and makes your profile private.",
  },
  {
    q: "Does it work on my phone?",
    a: "Yes. The whole app works in a phone browser, with a tab bar and a big + for logging. Add it to your home screen and it opens like an app.",
  },
  {
    q: "What happens to my data if the site shuts down?",
    a: "You can download a full JSON backup or CSV anytime from Settings, and re-import that JSON backup cleanly without losing titles, goals, or study progress.",
  },
];

type Pulse = Awaited<ReturnType<typeof getCommunityPulse>>;
type Top = Awaited<ReturnType<typeof getLeaderboard>>;

export default async function LandingPage() {
  const now = new Date();
  const [topWeek, topMonth, pulse, shelves] = await Promise.all([
    getLeaderboard({ from: subDays(now, 7), to: now, limit: 5 }),
    getLeaderboard({ from: subDays(now, 30), to: now, limit: 5 }),
    getCommunityPulse(subDays(now, 7)),
    getPreviewShelves(),
  ]);
  const pool = pickPool(shelves);
  const demo = buildLandingDemo(pool, now);
  const trending = (shelves.find((s) => s.key === "anime")?.items ?? []).filter((i) => i.coverUrl).slice(0, 8);

  const useMonthlyLeaderboard = topWeek.length < 5 && topMonth.length > topWeek.length;
  const leaderboard = useMonthlyLeaderboard ? topMonth : topWeek;
  const leaderboardPeriod = useMonthlyLeaderboard ? "This month" : "This week";

  return (
    <div data-landing className="flex min-h-svh flex-col overflow-x-clip bg-background text-foreground">
      <JsonLd
        data={[
          ...siteJsonLd(),
          {
            "@context": "https://schema.org",
            "@type": "FAQPage",
            mainEntity: FAQ.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
          },
        ]}
      />
      <SiteHeader />

      <main className="flex-1">
        <Hero pool={pool} pulse={pulse} />
        <Trending items={trending} />
        <Progress demo={demo} />
        <Capabilities />
        <Community top={leaderboard} periodLabel={leaderboardPeriod} />
        <Faq />
        <Closing />
      </main>

      <SiteFooter />
    </div>
  );
}

/* ------------------------------------------------------------------ primitives */

function Frame({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn("mx-auto w-full max-w-[1120px] px-5 sm:px-8", className)}>{children}</div>;
}

function Section({ id, className, children }: { id?: string; className?: string; children: ReactNode }) {
  return (
    <section id={id} className={cn("scroll-mt-16 py-16 sm:py-20", className)}>
      <Frame>{children}</Frame>
    </section>
  );
}

function H2({ children, className }: { children: ReactNode; className?: string }) {
  return <h2 className={cn("text-[clamp(1.5rem,2.6vw,2rem)] leading-[1.25] font-semibold tracking-[-0.015em]", className)}>{children}</h2>;
}

function Lead({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={cn("mt-3 max-w-[60ch] text-[16px] leading-[1.7] text-muted-foreground sm:text-[17px]", className)}>{children}</p>;
}

function PrimaryLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link
      href={href}
      className="inline-flex h-11 items-center rounded-md bg-primary px-5 text-[15px] font-medium text-primary-foreground transition-colors hover:bg-accent-hover"
    >
      {children}
    </Link>
  );
}

function SecondaryLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link
      href={href}
      className="inline-flex h-11 items-center rounded-md border border-line-strong bg-surface px-5 text-[15px] font-medium transition-colors hover:bg-muted"
    >
      {children}
    </Link>
  );
}

/* ---------------------------------------------------------------------- header */

function SiteHeader() {
  return (
    <header className="sticky top-0 z-40 border-b border-border bg-background/90 backdrop-blur">
      <Frame className="flex h-16 items-center gap-8">
        <Link href="/" className="shrink-0" aria-label="immersionlog home">
          <Wordmark markSize={16} textClassName="text-[16px] font-semibold" />
        </Link>
        <nav className="hidden items-center gap-6 text-[15px] text-muted-foreground md:flex">
          <Link href="/guide" className="transition-colors hover:text-foreground">
            Guide
          </Link>
          <Link href="/grammar-guide" className="transition-colors hover:text-foreground">
            Grammar
          </Link>
          <Link href="/titles" className="transition-colors hover:text-foreground">
            Titles
          </Link>
          <Link href="/tools" className="transition-colors hover:text-foreground">
            Tools
          </Link>
        </nav>
        <div className="ml-auto flex items-center gap-1 sm:gap-2">
          <PublicMobileNav />
          <ThemeToggle />
          <Link
            href="/login"
            className="hidden h-9 items-center px-3 text-[15px] text-muted-foreground transition-colors hover:text-foreground sm:inline-flex"
          >
            Sign in
          </Link>
          <Link
            href="/signup"
            className="inline-flex h-9 items-center rounded-md bg-primary px-4 text-[14px] font-medium whitespace-nowrap text-primary-foreground transition-colors hover:bg-accent-hover"
          >
            Create account
          </Link>
        </div>
      </Frame>
    </header>
  );
}

/* ------------------------------------------------------------------------ hero */

function Hero({ pool, pulse }: { pool: ReturnType<typeof pickPool>; pulse: Pulse }) {
  const proofStat =
    pulse.activeThisWeek >= 15 && pulse.secondsThisWeek > 0
      ? `${formatDuration(pulse.secondsThisWeek)} logged by ${formatNumber(pulse.activeThisWeek)} learners this week.`
      : pulse.totalSeconds > 0
        ? `${formatDuration(pulse.totalSeconds)} logged across ${formatNumber(pulse.totalSessions)} sessions by ${formatNumber(pulse.members)} ${pulse.members === 1 ? "learner" : "learners"}.`
        : null;

  return (
    <section>
      <Frame className="grid items-center gap-10 pt-12 pb-16 sm:pt-16 sm:pb-20 lg:grid-cols-[minmax(0,0.95fr)_minmax(0,1.05fr)] lg:gap-14">
        <div>
          {/* Stacked layouts get the cat above the headline; side by side, it sits on the preview. */}
          <Mascot size={80} className="mb-6 lg:hidden" />
          <h1 className="max-w-[16ch] text-[clamp(2.25rem,4.6vw,3.3rem)] leading-[1.12] font-semibold tracking-[-0.02em]">
            Track your Japanese immersion.
          </h1>
          <p className="mt-5 max-w-[52ch] text-[16px] leading-[1.7] text-muted-foreground sm:text-[17px]">
            Time sessions or log hours and characters read across anime, manga, visual novels, books, YouTube and podcasts.
            Keep grammar and kanji study separate, and export everything as JSON or CSV anytime.
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-3">
            <PrimaryLink href="/signup">Create a free account</PrimaryLink>
            <SecondaryLink href="/login">Sign in</SecondaryLink>
          </div>
          <p className="mt-5 text-sm text-pretty text-dim">
            Free, no ads.{proofStat ? ` ${proofStat}` : ""}
          </p>
        </div>

        <div className="relative min-w-0">
          <Mascot size={80} perched className="absolute right-8 bottom-full hidden lg:block" />
          <InteractiveTrackerPreview pool={pool} />
        </div>
      </Frame>
    </section>
  );
}

/* -------------------------------------------------------------------- trending */

/** This week's trending anime on AniList (the same cached shelf Discover uses), linked to AniList. */
function Trending({ items }: { items: SearchResult[] }) {
  if (items.length < 4) return null;
  return (
    <section className="border-t border-border">
      <Frame className="py-10 sm:py-12">
        <div className="mb-5 flex items-baseline justify-between gap-3">
          <h2 className="text-sm font-semibold">Trending on AniList this week</h2>
          <Link href="/signup?next=%2Fdiscover" className="text-sm text-primary hover:underline hover:underline-offset-4">
            Browse in Discover
          </Link>
        </div>
        <ul className="grid grid-cols-4 gap-x-3 gap-y-5 sm:grid-cols-8 sm:gap-x-4">
          {items.map((item) => (
            <li key={item.sourceId}>
              <a
                href={item.externalUrl ?? `https://anilist.co/anime/${item.sourceId}`}
                target="_blank"
                rel="noopener noreferrer"
                className="group grid gap-1.5"
              >
                <Poster src={item.coverUrl} title={item.title} type={item.mediaType} sizes="(max-width: 640px) 25vw, 130px" />
                <span className="line-clamp-2 text-xs font-medium group-hover:text-primary">{item.title}</span>
              </a>
            </li>
          ))}
        </ul>
      </Frame>
    </section>
  );
}

/* -------------------------------------------------------------------- progress */

function Progress({ demo }: { demo: LandingDemo }) {
  const days = buildHeatmapDays();
  return (
    <Section id="progress" className="border-t border-border bg-surface-2/60">
      <div className="max-w-2xl">
        <H2>See where the hours go</H2>
        <Lead>
          Every session lands in a daily chart by medium and a year-long activity heatmap, with streaks and reading speed in
          characters per hour. Hover any bar to inspect a day.
        </Lead>
      </div>
      <div className="mt-10 grid gap-5">
        <ReportChartPreview report={demo.report} />
        <div className="overflow-hidden rounded-xl border border-border bg-surface">
          <div className="p-5 sm:p-6">
            <p className="mb-4 text-sm font-semibold">This year</p>
            <Heatmap days={days} minCell={3} maxCell={16} gap={3} />
          </div>
          <dl className="grid grid-cols-3 divide-x divide-border border-t border-border">
            {[
              ["Streak", "47 days"],
              ["Reading", "11.4k chars/h"],
              ["This year", "412 h"],
            ].map(([k, v]) => (
              <div key={k} className="px-5 py-4 sm:px-6">
                <dt className="text-xs text-muted-foreground">{k}</dt>
                <dd className="mt-1 text-[15px] font-semibold tabular-nums">{v}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
    </Section>
  );
}

/* ----------------------------------------------------- capabilities & study */

const TRACKING_TOOLS = [
  {
    icon: Puzzle,
    title: "Browser extension",
    body: "Time or log YouTube, anime streams and any tab straight from Chrome or Firefox.",
  },
  {
    icon: Terminal,
    title: "VN texthooker",
    body: "Connect LunaTranslator or Textractor locally over WebSocket to count characters and active reading time.",
  },
  {
    icon: Download,
    title: "Portable backups & imports",
    body: "Download or restore a full JSON backup (or CSV) anytime, and import existing logs from Toggl, AniList, MyAnimeList or spreadsheets.",
  },
  {
    icon: BarChart3,
    title: "Embeddable card & reports",
    body: "A live SVG heatmap card for GitHub or forums, plus yearly and monthly summaries.",
  },
];

const STUDY_LINKS = [
  {
    title: "Grammar course",
    body: "65 lessons with glossed sentences",
    href: "/grammar-guide",
  },
  {
    title: "Grammar SRS",
    body: "715 N5 to N1 fill-in-the-blank reviews",
    href: "/grammar/n5",
  },
  {
    title: "Kanji SRS",
    body: "All 2,136 jōyō kanji · Free account",
    href: "/signup?next=%2Fkanji",
  },
  {
    title: "Practice tools",
    body: "Kana quiz, conjugation drill and reading-speed test",
    href: "/tools",
  },
  {
    title: "Quickstart & media finder",
    body: "Community guides and difficulty-ranked recommendations",
    href: "/guide",
  },
];

function Capabilities() {
  return (
    <Section id="tools" className="border-t border-border">
      <div className="max-w-2xl">
        <H2>Built for long-term tracking</H2>
        <Lead>
          Log quickly from your browser or desktop setup, export your complete history anytime, and keep grammar or kanji
          study separate from immersion hours.
        </Lead>
      </div>

      <div className="mt-10 grid gap-6 lg:grid-cols-2">
        <div className="overflow-hidden rounded-xl border border-border bg-surface">
          <div className="border-b border-border px-5 py-3.5">
            <h3 className="text-sm font-semibold">Tracking &amp; data ownership</h3>
          </div>
          <ul className="divide-y divide-border">
            {TRACKING_TOOLS.map((item) => (
              <li key={item.title} className="flex items-start gap-3.5 px-5 py-4">
                <item.icon className="mt-0.5 size-4 shrink-0 text-primary" strokeWidth={1.75} aria-hidden />
                <div className="min-w-0">
                  <p className="text-sm font-semibold">{item.title}</p>
                  <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{item.body}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>

        <div className="overflow-hidden rounded-xl border border-border bg-surface">
          <div className="border-b border-border px-5 py-3.5">
            <h3 className="text-sm font-semibold">Study, kept separate</h3>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Grammar and kanji tools live alongside your log without counting toward immersion hours.
            </p>
          </div>
          <ul className="divide-y divide-border">
            {STUDY_LINKS.map((item) => (
              <li key={item.title}>
                <Link
                  href={item.href}
                  className="group flex items-center justify-between gap-4 px-5 py-3.5 transition-colors hover:bg-surface-2/60"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold group-hover:text-primary">{item.title}</p>
                    <p className="mt-0.5 text-sm text-muted-foreground">{item.body}</p>
                  </div>
                  <ChevronRight className="size-4 shrink-0 text-dim transition-colors group-hover:text-foreground" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </Section>
  );
}

/* ------------------------------------------------------------------- community */

function Community({ top, periodLabel }: { top: Top; periodLabel: string }) {
  return (
    <Section id="community" className="border-t border-border bg-surface-2/60">
      <div className="grid items-center gap-10 lg:grid-cols-2 lg:gap-16">
        <div>
          <H2>Other people doing the same</H2>
          <Lead>
            Follow other learners and see what they&apos;re reading as they log it. Weekly and all-time rankings, per medium
            or overall, that you can opt out of in Settings. Clubs for reading the same book at the same time.
          </Lead>
        </div>
        <div className="overflow-hidden rounded-xl border border-border bg-surface">
          <div className="flex items-baseline justify-between gap-3 border-b border-border px-5 py-3.5">
            <span className="text-sm font-semibold">{periodLabel}</span>
            <Link href="/signup?next=%2Franking" className="text-sm text-primary hover:underline hover:underline-offset-4">
              Join the ranking
            </Link>
          </div>
          {top.length > 0 ? (
            <ol>
              {top.map((row) => (
                <li key={row.userId} className="flex items-center gap-3 border-b border-border px-5 py-3 last:border-b-0">
                  <span className="w-4 shrink-0 text-sm text-dim tabular-nums">{row.rank}</span>
                  <Avatar name={row.name} image={row.image} size="sm" />
                  <span className="min-w-0 flex-1 truncate text-sm">{row.name}</span>
                  <span className="shrink-0 text-sm text-muted-foreground tabular-nums">{formatDuration(row.seconds)}</span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="px-5 py-6 text-sm text-muted-foreground">Nobody has logged time in this period yet.</p>
          )}
        </div>
      </div>
    </Section>
  );
}

/* ------------------------------------------------------------------------- faq */

function Faq() {
  return (
    <Section id="faq" className="border-t border-border">
      <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] lg:gap-16">
        <div>
          <H2>Questions</H2>
          <p className="mt-4 text-[15px] leading-[1.7] text-muted-foreground">
            Check the{" "}
            <Link href="/guide" className="text-primary underline-offset-4 hover:underline">
              learning guide
            </Link>{" "}
            for setup and media suggestions, or see{" "}
            <Link href="/compare" className="text-primary underline-offset-4 hover:underline">
              how immersionlog compares
            </Link>{" "}
            to spreadsheets and Toggl.
          </p>
        </div>
        <div className="divide-y divide-border border-y border-border">
          {FAQ.map((f) => (
            <details key={f.q} className="group">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-5 text-[16px] font-medium [&::-webkit-details-marker]:hidden">
                {f.q}
                <span aria-hidden className="text-lg leading-none text-dim transition-transform group-open:rotate-45">
                  +
                </span>
              </summary>
              <p className="max-w-[62ch] pb-6 text-[15px] leading-[1.75] text-muted-foreground">{f.a}</p>
            </details>
          ))}
        </div>
      </div>
    </Section>
  );
}

/* ---------------------------------------------------------------------- closing */

function Closing() {
  return (
    <section className="border-t border-border bg-surface-2/40">
      <Frame className="py-16 text-center sm:py-20">
        <H2>Start your logbook</H2>
        <p className="mx-auto mt-3 max-w-[48ch] text-[16px] leading-[1.7] text-muted-foreground">
          Free, no ads, and exportable as JSON or CSV whenever you want.
        </p>
        <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
          <PrimaryLink href="/signup">Create a free account</PrimaryLink>
          <SecondaryLink href="/login">Sign in</SecondaryLink>
        </div>
      </Frame>
    </section>
  );
}

/* ----------------------------------------------------------------------- footer */

function SiteFooter() {
  const col = "grid content-start gap-3 text-muted-foreground";
  const link = "transition-colors hover:text-foreground";
  return (
    <footer className="border-t border-border">
      <Frame className="py-14">
        <div className="grid grid-cols-2 gap-x-8 gap-y-10 text-sm sm:grid-cols-4 lg:grid-cols-[minmax(0,1.6fr)_repeat(3,minmax(0,1fr))]">
          <div className="col-span-2 sm:col-span-4 lg:col-span-1">
            <Wordmark markSize={14} textClassName="text-[15px] font-semibold" />
            <p className="mt-3 max-w-xs leading-[1.7] text-muted-foreground">
              A tracker for everything you read, watch and hear in Japanese.
            </p>
          </div>
          <nav aria-label="Learn" className={col}>
            <p className="font-medium text-foreground">Learn</p>
            <Link href="/guide" className={link}>
              Learning guide
            </Link>
            <Link href="/grammar-guide" className={link}>
              Grammar course
            </Link>
            <Link href="/titles" className={link}>
              Japanese titles
            </Link>
            <Link href="/compare" className={link}>
              How it compares
            </Link>
            <Link href="/tools/reading-speed" className={link}>
              Reading speed test
            </Link>
          </nav>
          <nav aria-label="Tools and decks" className={col}>
            <p className="font-medium text-foreground">Tools &amp; decks</p>
            <Link href="/grammar/n5" className={link}>
              JLPT grammar decks
            </Link>
            <Link href="/tools" className={link}>
              Practice tools
            </Link>
            <Link href="/tools/kana" className={link}>
              Kana quiz
            </Link>
            <Link href="/tools/conjugation" className={link}>
              Conjugation drill
            </Link>
          </nav>
          <nav aria-label="Account" className={col}>
            <p className="font-medium text-foreground">Account</p>
            <Link href="/signup" className={link}>
              Create account
            </Link>
            <Link href="/login" className={link}>
              Sign in
            </Link>
            <Link href="/terms" className={link}>
              Terms
            </Link>
            <Link href="/privacy" className={link}>
              Privacy
            </Link>
          </nav>
        </div>
        <p className="mt-12 text-xs leading-[1.7] text-dim">
          Cover art and titles from{" "}
          <a href="https://anilist.co" className="underline-offset-4 hover:underline" rel="noopener" target="_blank">
            AniList
          </a>
          , MyAnimeList (Jikan), Syosetu, VNDB, TMDB, Google Books, NDL Search and Jiten.moe.
        </p>
      </Frame>
    </footer>
  );
}
