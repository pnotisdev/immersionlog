import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import { subDays } from "date-fns";
import type { Metadata } from "next";
import { ArrowRight, BookOpen, ChevronRight, Download, Puzzle, Terminal, Users } from "lucide-react";
import type { MediaType } from "@/db/schema";
import { coverTint } from "@/lib/cover-tint";
import { formatDuration, formatNumber } from "@/lib/format";
import { buildHeatmapDays, buildLandingDemo, getPreviewShelves, pickPool, type LandingDemo } from "@/lib/marketing-preview";
import { getLeaderboard } from "@/lib/ranking-queries";
import { JsonLd, siteJsonLd } from "@/lib/seo";
import { getCommunityPulse } from "@/lib/social-queries";
import { jitenOf, listPublicTitles, titlePath } from "@/lib/titles";
import { cn } from "@/lib/utils";
import { Wordmark } from "@/components/layout/mark";
import { Mascot } from "@/components/layout/mascot";
import { PublicMobileNav } from "@/components/layout/public-mobile-nav";
import { CatalogShowcase, type ShowcaseTitle } from "@/components/marketing/catalog-showcase";
import { HeroSpotlight, type HeroSpotlightItem } from "@/components/marketing/hero-spotlight";
import { ReportChartPreview } from "@/components/marketing/report-preview";
import { ThemeToggle } from "@/components/marketing/theme-toggle";
import { Avatar } from "@/components/ranking/avatar";
import { Heatmap } from "@/components/stats/heatmap";

/*
 * Editorial, art-led landing page matching the signed-in logbook aesthetic:
 * warm paper & indigo ink in light mode, obsidian graphite in dark mode,
 * blurred cover washes, hairline tables, and real Japanese titles.
 */

export const metadata: Metadata = {
  title: { absolute: "immersionlog: Japanese immersion tracker" },
  description:
    "Track your Japanese immersion across anime, manga, visual novels, light novels, books and podcasts — with Jiten linguistic difficulty, exact character counts, and zero-friction auto-tracking.",
  alternates: { canonical: "/" },
};

const FAQ: { q: string; a: string }[] = [
  {
    q: "Is immersionlog free?",
    a: "Yes. Every tracking feature, Jiten difficulty profile, SRS deck, club schedule, and JSON/CSV export is free with no ads or paid tier.",
  },
  {
    q: "What counts as immersion vs. study?",
    a: "Anything you watch, read, or listen to in Japanese counts as immersion. Built-in N5–N1 grammar reviews and 2,136 joyo kanji reviews stay in a separate study lane.",
  },
  {
    q: "How does auto-tracking work?",
    a: "Install the v2 browser extension (Chrome/Firefox) for YouTube, Netflix, Crunchyroll, asbplayer, Ttsu Reader, Mokuro, Syosetu, Kakuyomu, and MangaDex, or drop immersionlog-mpv.lua into mpv. Prefer manual logs? Switch any bar to Manual.",
  },
  {
    q: "Can I migrate my existing lists and timers?",
    a: "Yes. Import libraries from AniList, MyAnimeList, VNDB, LearnNatively, or Bookmeter, import session history from Toggl Track or CSV, and export/restore full JSON backups anytime.",
  },
  {
    q: "Are profiles and leaderboards required to be public?",
    a: "No. Your library and sessions can be flipped to private or excluded from rankings anytime in Settings.",
  },
];

type Pulse = Awaited<ReturnType<typeof getCommunityPulse>>;
type Top = Awaited<ReturnType<typeof getLeaderboard>>;

interface LeadProfileDetails {
  title: string;
  titleNative: string | null;
  href: string;
  characters: number | null;
  wordCount: number | null;
  uniqueWords: number | null;
  uniqueKanji: number | null;
  dialoguePercentage: number | null;
  difficulty: number | null;
  speechSpeed: number | null;
}

const SPOTLIGHT_TYPES: MediaType[] = ["anime", "visual_novel", "light_novel", "manga"];

export default async function LandingPage() {
  const now = new Date();
  const [topWeek, topMonth, pulse, shelves, publicTitles] = await Promise.all([
    getLeaderboard({ from: subDays(now, 7), to: now, limit: 5 }),
    getLeaderboard({ from: subDays(now, 30), to: now, limit: 5 }),
    getCommunityPulse(subDays(now, 7)),
    getPreviewShelves(),
    listPublicTitles({ limit: 120 }),
  ]);

  const pool = pickPool(shelves);
  const demo = buildLandingDemo(pool, now);

  // Build 4 hero spotlight titles spanning anime, VN, LN, and manga, preferring real public titles.
  const rawSpotCandidates: {
    id: string;
    href: string;
    title: string;
    titleNative: string | null;
    mediaType: MediaType;
    year: number | null;
    coverUrl: string | null;
    difficulty: number | null;
    characterCount: number | null;
    uniqueKanji: number | null;
    wordCount: number | null;
    uniqueWords: number | null;
    dialoguePercentage: number | null;
    speechSpeed: number | null;
    learners: number;
    seconds: number;
  }[] = [];

  for (const t of SPOTLIGHT_TYPES) {
    const pub =
      publicTitles.find((p) => p.type === t && p.coverUrl && jitenOf(p)?.difficulty != null) ??
      publicTitles.find((p) => p.type === t && p.coverUrl);
    if (pub) {
      const j = jitenOf(pub);
      rawSpotCandidates.push({
        id: pub.id,
        href: titlePath(pub),
        title: pub.title,
        titleNative: pub.titleNative,
        mediaType: pub.type,
        year: pub.year,
        coverUrl: pub.coverUrl,
        difficulty: j?.difficulty ?? null,
        characterCount: j?.characterCount ?? null,
        uniqueKanji: j?.uniqueKanji ?? null,
        wordCount: j?.wordCount ?? null,
        uniqueWords: j?.uniqueWords ?? null,
        dialoguePercentage: j?.dialoguePercentage ?? null,
        speechSpeed: j?.speechSpeed ?? null,
        learners: pub.learners,
        seconds: pub.seconds,
      });
      continue;
    }
    const ext = pool.find((x) => x.mediaType === t && x.coverUrl);
    if (ext) {
      rawSpotCandidates.push({
        id: `${ext.source}:${ext.sourceId}`,
        href: "/titles",
        title: ext.title,
        titleNative: ext.titleNative,
        mediaType: ext.mediaType,
        year: ext.year,
        coverUrl: ext.coverUrl,
        difficulty: null,
        characterCount: null,
        uniqueKanji: null,
        wordCount: null,
        uniqueWords: null,
        dialoguePercentage: null,
        speechSpeed: null,
        learners: 0,
        seconds: 0,
      });
    }
  }

  const tints = await Promise.all(rawSpotCandidates.map((c) => coverTint(c.coverUrl)));
  const spotlightItems: HeroSpotlightItem[] = rawSpotCandidates.map((c, idx) => ({
    id: c.id,
    href: c.href,
    title: c.title,
    titleNative: c.titleNative,
    mediaType: c.mediaType,
    year: c.year,
    coverUrl: c.coverUrl,
    tint: tints[idx] ?? null,
    difficulty: c.difficulty,
    characterCount: c.characterCount,
    uniqueKanji: c.uniqueKanji,
    speechSpeed: c.speechSpeed,
    learners: c.learners,
    seconds: c.seconds,
  }));

  const richCandidate =
    rawSpotCandidates.find((c) => c.characterCount && c.uniqueKanji && c.difficulty != null) ?? rawSpotCandidates[0];
  const leadProfile: LeadProfileDetails | null = richCandidate
    ? {
        title: richCandidate.title,
        titleNative: richCandidate.titleNative,
        href: richCandidate.href,
        characters: richCandidate.characterCount,
        wordCount: richCandidate.wordCount,
        uniqueWords: richCandidate.uniqueWords,
        uniqueKanji: richCandidate.uniqueKanji,
        dialoguePercentage: richCandidate.dialoguePercentage,
        difficulty: richCandidate.difficulty,
        speechSpeed: richCandidate.speechSpeed,
      }
    : null;

  // Build real catalog showcase tiles (fallback to browse pool if public catalog is sparse).
  const showcaseMap = new Map<string, ShowcaseTitle>();
  for (const pub of publicTitles) {
    if (!pub.coverUrl) continue;
    const j = jitenOf(pub);
    showcaseMap.set(pub.id, {
      id: pub.id,
      href: titlePath(pub),
      title: pub.title,
      titleNative: pub.titleNative,
      type: pub.type,
      coverUrl: pub.coverUrl,
      difficulty: j?.difficulty ?? null,
      characterCount: j?.characterCount ?? null,
      learners: pub.learners,
    });
    if (showcaseMap.size >= 42) break;
  }
  if (showcaseMap.size < 18) {
    for (const ext of pool) {
      if (!ext.coverUrl) continue;
      const key = `${ext.source}:${ext.sourceId}`;
      if (showcaseMap.has(key)) continue;
      showcaseMap.set(key, {
        id: key,
        href: `/titles?type=${ext.mediaType}`,
        title: ext.title,
        titleNative: ext.titleNative,
        type: ext.mediaType,
        coverUrl: ext.coverUrl,
        difficulty: null,
        characterCount: null,
        learners: 0,
      });
      if (showcaseMap.size >= 24) break;
    }
  }
  const showcaseItems = [...showcaseMap.values()];

  const useMonthlyLeaderboard = topWeek.length < 5 && topMonth.length > topWeek.length;
  const leaderboard = useMonthlyLeaderboard ? topMonth : topWeek;
  const leaderboardPeriod = useMonthlyLeaderboard ? "This month" : "This week";
  const heroTint = spotlightItems[0]?.tint ?? null;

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
        <Hero spotlightItems={spotlightItems} pulse={pulse} tint={heroTint} />
        <CatalogShowcase items={showcaseItems} />
        <ProductCraft profile={leadProfile} />
        <Progress demo={demo} />
        <CommunityAndStudy top={leaderboard} periodLabel={leaderboardPeriod} />
        <Faq />
        <Closing tint={heroTint} />
      </main>

      <SiteFooter />
    </div>
  );
}

/* ------------------------------------------------------------------ primitives */

function Frame({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn("mx-auto w-full max-w-[1160px] px-5 sm:px-8", className)}>{children}</div>;
}

function H2({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <h2 className={cn("text-[clamp(1.5rem,2.6vw,2rem)] leading-[1.22] font-semibold tracking-[-0.015em]", className)}>
      {children}
    </h2>
  );
}

function PrimaryLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link
      href={href}
      className="inline-flex h-10 items-center gap-1.5 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground transition-colors hover:bg-accent-hover"
    >
      {children}
    </Link>
  );
}

function SecondaryLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link
      href={href}
      className="inline-flex h-10 items-center gap-1.5 rounded-md border border-line-strong bg-surface px-4 text-sm font-medium transition-colors hover:bg-muted"
    >
      {children}
    </Link>
  );
}

/* ---------------------------------------------------------------------- header */

function SiteHeader() {
  return (
    <header className="sticky top-0 z-40 border-b border-border/70 bg-background/90 backdrop-blur-md">
      <Frame className="flex h-14 items-center gap-8">
        <Link href="/" className="shrink-0" aria-label="immersionlog home">
          <Wordmark markSize={16} textClassName="text-[15px] font-semibold" />
        </Link>
        <nav className="hidden items-center gap-6 text-sm text-muted-foreground md:flex">
          <Link href="/titles" className="transition-colors hover:text-foreground">
            Titles
          </Link>
          <Link href="/guide" className="transition-colors hover:text-foreground">
            Guide
          </Link>
          <Link href="/grammar-guide" className="transition-colors hover:text-foreground">
            Grammar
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
            className="hidden h-8 items-center px-3 text-sm text-muted-foreground transition-colors hover:text-foreground sm:inline-flex"
          >
            Sign in
          </Link>
          <Link
            href="/signup"
            className="inline-flex h-8 items-center rounded-md bg-primary px-3.5 text-[13px] font-medium whitespace-nowrap text-primary-foreground transition-colors hover:bg-accent-hover"
          >
            Start logging
          </Link>
        </div>
      </Frame>
    </header>
  );
}

/* ------------------------------------------------------------------------ hero */

function Hero({
  spotlightItems,
  pulse,
  tint,
}: {
  spotlightItems: HeroSpotlightItem[];
  pulse: Pulse;
  tint: string | null;
}) {
  const proofStat =
    pulse.activeThisWeek >= 15 && pulse.secondsThisWeek > 0
      ? `${formatDuration(pulse.secondsThisWeek)} logged by ${formatNumber(pulse.activeThisWeek)} learners this week`
      : pulse.totalSeconds > 0
        ? `${formatDuration(pulse.totalSeconds)} across ${formatNumber(pulse.totalSessions)} sessions by ${formatNumber(pulse.members)} ${pulse.members === 1 ? "learner" : "learners"}`
        : "Free & open Japanese logbook";

  return (
    <section
      className="relative overflow-hidden"
      style={tint ? ({ "--tint": tint } as CSSProperties) : undefined}
    >
      {/* Ambient top tint wash matching the signed-in dashboard / title headers */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 h-80 opacity-45 dark:opacity-35"
        style={{
          background:
            "radial-gradient(65% 100% at 50% 0%, color-mix(in srgb, var(--tint, var(--primary)) 22%, transparent), transparent 72%)",
        }}
      />

      <Frame className="relative pt-10 pb-14 sm:pt-14 sm:pb-16">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-2xl">
            <p className="inline-flex items-center gap-2 text-xs font-medium text-dim">
              <span lang="ja" className="text-foreground/75">
                日本語イマージョン記録
              </span>
              <span>·</span>
              <span>{proofStat}</span>
            </p>
            <h1 className="mt-3 text-[clamp(2.1rem,4.4vw,3.15rem)] leading-[1.1] font-semibold tracking-[-0.02em]">
              Your Japanese immersion, measured properly.
            </h1>
            <p className="mt-4 max-w-[58ch] text-[15px] leading-[1.7] text-muted-foreground sm:text-[16px]">
              Log anime, visual novels, light novels, manga, and podcasts in one quiet logbook — with Jiten linguistic
              difficulty, exact character counts, and automatic tracking.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 lg:pb-1">
            <PrimaryLink href="/signup">
              Create free account <ArrowRight className="size-3.5" />
            </PrimaryLink>
            <SecondaryLink href="/titles">Explore titles</SecondaryLink>
          </div>
        </div>

        <div className="mt-8 sm:mt-10">
          <HeroSpotlight items={spotlightItems} />
        </div>
      </Frame>
    </section>
  );
}

/* ----------------------------------------------------- product craft & jiten */

const WORKFLOW_PILLARS = [
  {
    icon: Puzzle,
    title: "Extension v2 & mpv",
    body: "Auto-track YouTube, Netflix, Crunchyroll, asbplayer, Ttsu Reader, Mokuro, Syosetu, Kakuyomu, MangaDex, and mpv with idle detection.",
  },
  {
    icon: Terminal,
    title: "Texthooker + Yomitan",
    body: "Hook LunaTranslator or Textractor over WebSocket to count active reading speed plus automatic Yomitan dictionary lookups/min.",
  },
  {
    icon: Download,
    title: "Painless migration",
    body: "Import lists from AniList, MyAnimeList, VNDB, LearnNatively, or Bookmeter, import Toggl/CSV logs, and export JSON anytime.",
  },
  {
    icon: Users,
    title: "Clubs, 3×3s & Bingo",
    body: "Join weekly book & VN club reading schedules, post spoiler-tagged reviews, track Seasonal Bingo, and export 3×3 PNGs.",
  },
];

function ProductCraft({ profile }: { profile: LeadProfileDetails | null }) {
  const jitenCells: [string, string][] = profile
    ? [
        ["Characters", profile.characters ? formatNumber(profile.characters) : "—"],
        ["Words", profile.wordCount ? formatNumber(profile.wordCount) : "—"],
        ["Unique kanji", profile.uniqueKanji ? formatNumber(profile.uniqueKanji) : "—"],
        ["Jiten difficulty", profile.difficulty != null ? `${profile.difficulty.toFixed(2)} / 5` : "—"],
        ["Unique words", profile.uniqueWords ? formatNumber(profile.uniqueWords) : "—"],
        ["Dialogue", profile.dialoguePercentage != null ? `${Math.round(profile.dialoguePercentage)}%` : "—"],
        ["Speech speed", profile.speechSpeed ? `${Math.round(profile.speechSpeed)} mora/min` : "—"],
      ]
    : [
        ["Characters", "51,221"],
        ["Words", "22,539"],
        ["Unique kanji", "1,101"],
        ["Jiten difficulty", "2.77 / 5"],
        ["Unique words", "3,647"],
        ["Dialogue", "100%"],
        ["Speech speed", "324 mora/min"],
      ];

  return (
    <section className="border-t border-border/70">
      <Frame className="py-14 sm:py-16">
        <div className="grid items-start gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)] lg:gap-14">
          <div>
            <p className="text-xs font-medium text-dim">Know what you&apos;re picking up</p>
            <H2 className="mt-1.5">Linguistic difficulty before page one</H2>
            <p className="mt-3 max-w-[54ch] text-[15px] leading-[1.7] text-muted-foreground">
              Every anime, visual novel, and book pulls vocabulary density, kanji counts, dialogue ratio, and speech speed
              from Jiten.moe alongside community Elo pairwise comparisons.
            </p>
            {profile && (
              <p className="mt-4 text-xs text-dim">
                Live sample:{" "}
                <Link href={profile.href} className="font-medium text-primary hover:underline">
                  {profile.title}
                  {profile.titleNative ? ` (${profile.titleNative})` : ""}
                </Link>
              </p>
            )}
          </div>

          <div className="rounded-xl border border-border/80 bg-surface p-5 sm:p-6">
            <div className="flex items-baseline justify-between gap-2 border-b border-border/70 pb-3">
              <span className="text-sm font-semibold">Jiten.moe linguistic profile</span>
              <span className="text-xs text-dim">Unboxed metrics · per title</span>
            </div>
            <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-4">
              {jitenCells.map(([label, val]) => (
                <div key={label}>
                  <dt className="text-xs text-dim">{label}</dt>
                  <dd className="mt-0.5 text-[15px] font-semibold tabular-nums">{val}</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>

        <div className="mt-12 grid divide-y divide-border/70 border-y border-border/70 sm:grid-cols-2 sm:divide-x sm:divide-y-0 lg:grid-cols-4">
          {WORKFLOW_PILLARS.map((pillar) => (
            <div key={pillar.title} className="py-5 sm:px-5 sm:first:pl-0 sm:last:pr-0">
              <pillar.icon className="size-4 text-primary" strokeWidth={1.75} aria-hidden />
              <h3 className="mt-2.5 text-sm font-semibold">{pillar.title}</h3>
              <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">{pillar.body}</p>
            </div>
          ))}
        </div>
      </Frame>
    </section>
  );
}

/* -------------------------------------------------------------------- progress */

function Progress({ demo }: { demo: LandingDemo }) {
  const days = buildHeatmapDays();
  return (
    <section id="progress" className="border-t border-border/70 bg-surface-2/40">
      <Frame className="py-14 sm:py-16">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="max-w-2xl">
            <p className="text-xs font-medium text-dim">Reports &amp; activity rhythm</p>
            <H2 className="mt-1">Every session builds the picture</H2>
            <p className="mt-2 text-[15px] leading-[1.7] text-muted-foreground">
              Hover any day on the chart or inspect your year-long heatmap, medium split, streak, and reading speed in
              characters per hour.
            </p>
          </div>
          <Link
            href="/compare"
            className="text-sm font-medium text-primary hover:underline hover:underline-offset-4"
          >
            Compare vs. spreadsheets &amp; Toggl →
          </Link>
        </div>

        <div className="mt-8 grid gap-5">
          <ReportChartPreview report={demo.report} />
          <div className="overflow-hidden rounded-xl border border-border bg-surface">
            <div className="p-5 sm:p-6">
              <p className="mb-4 text-sm font-semibold">Activity heatmap</p>
              <Heatmap days={days} minCell={3} maxCell={16} gap={3} />
            </div>
            <dl className="grid grid-cols-2 divide-x divide-y divide-border border-t border-border sm:grid-cols-4 sm:divide-y-0">
              {[
                ["Today", "1h 21m", "Avg 1h 57m/day"],
                ["Streak", "47 days", "Grace day enabled"],
                ["Reading speed", "11.4k /h", "Visual novels & books"],
                ["This year", "412 h", "Exportable CSV / JSON"],
              ].map(([k, v, hint]) => (
                <div key={k} className="px-5 py-4 sm:px-6">
                  <dt className="text-xs text-dim">{k}</dt>
                  <dd className="mt-1 text-lg font-semibold tabular-nums">{v}</dd>
                  <dd className="text-[11px] text-muted-foreground">{hint}</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      </Frame>
    </section>
  );
}

/* -------------------------------------------------------- community & study */

const STUDY_LINKS = [
  { title: "Grammar course", body: "65 lessons with glossed sentences", href: "/grammar-guide" },
  { title: "Grammar SRS", body: "715 N5–N1 fill-in-the-blank reviews", href: "/grammar/n5" },
  { title: "Kanji SRS", body: "All 2,136 jōyō kanji · Free account", href: "/signup?next=%2Fkanji" },
  { title: "Practice tools", body: "Kana quiz, conjugation drill & reading-speed test", href: "/tools" },
  { title: "Immersion guide", body: "Step-by-step path from kana to native media", href: "/guide" },
];

function CommunityAndStudy({ top, periodLabel }: { top: Top; periodLabel: string }) {
  return (
    <section id="community" className="border-t border-border/70">
      <Frame className="py-14 sm:py-16">
        <div className="grid gap-10 lg:grid-cols-2 lg:gap-12">
          <div>
            <div className="flex items-baseline justify-between gap-3">
              <div>
                <p className="text-xs font-medium text-dim">Community leaderboard · {periodLabel}</p>
                <H2 className="mt-1">Learners logging right now</H2>
              </div>
              <Link
                href="/signup?next=%2Franking"
                className="text-sm font-medium text-primary hover:underline hover:underline-offset-4"
              >
                Full ranking →
              </Link>
            </div>

            <div className="mt-5 overflow-hidden rounded-xl border border-border bg-surface">
              {top.length > 0 ? (
                <ol className="divide-y divide-border/70">
                  {top.map((row) => (
                    <li key={row.userId} className="flex items-center gap-3 px-4 py-3">
                      <span className="w-5 shrink-0 text-xs font-medium text-dim tabular-nums">#{row.rank}</span>
                      <Avatar name={row.name} image={row.image} size="sm" />
                      <Link
                        href={`/u/${row.username}`}
                        className="min-w-0 flex-1 truncate text-sm font-medium hover:text-primary"
                      >
                        {row.name}
                      </Link>
                      <span className="rounded bg-muted px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground tabular-nums">
                        Lv {row.level.level}
                      </span>
                      <span className="shrink-0 text-sm font-medium text-foreground tabular-nums">
                        {formatDuration(row.seconds)}
                      </span>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="px-5 py-6 text-sm text-muted-foreground">Nobody has logged time in this period yet.</p>
              )}
            </div>
          </div>

          <div>
            <div className="flex items-baseline justify-between gap-3">
              <div>
                <p className="text-xs font-medium text-dim">Study tools, kept separate</p>
                <H2 className="mt-1">Built-in Japanese study</H2>
              </div>
              <BookOpen className="size-4 text-dim" aria-hidden />
            </div>

            <div className="mt-5 overflow-hidden rounded-xl border border-border bg-surface">
              <ul className="divide-y divide-border/70">
                {STUDY_LINKS.map((item) => (
                  <li key={item.title}>
                    <Link
                      href={item.href}
                      className="group flex items-center justify-between gap-4 px-4 py-3.5 transition-colors hover:bg-surface-2/60"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-semibold group-hover:text-primary">{item.title}</p>
                        <p className="text-xs text-muted-foreground">{item.body}</p>
                      </div>
                      <ChevronRight
                        className="size-4 shrink-0 text-dim transition-colors group-hover:text-foreground"
                        aria-hidden
                      />
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      </Frame>
    </section>
  );
}

/* ------------------------------------------------------------------------- faq */

function Faq() {
  return (
    <section id="faq" className="border-t border-border/70">
      <Frame className="py-14 sm:py-16">
        <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] lg:gap-14">
          <div>
            <p className="text-xs font-medium text-dim">Details</p>
            <H2 className="mt-1">Questions</H2>
            <p className="mt-3 text-sm leading-[1.7] text-muted-foreground">
              Everything is free, portable, and built specifically for Japanese learners — read the{" "}
              <Link href="/guide" className="text-primary underline-offset-4 hover:underline">
                learning guide
              </Link>{" "}
              for setup tips.
            </p>
          </div>
          <div className="divide-y divide-border border-y border-border">
            {FAQ.map((f) => (
              <details key={f.q} className="group">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-4 text-[15px] font-medium [&::-webkit-details-marker]:hidden">
                  {f.q}
                  <span aria-hidden className="text-lg leading-none text-dim transition-transform group-open:rotate-45">
                    +
                  </span>
                </summary>
                <p className="max-w-[64ch] pb-5 text-sm leading-[1.75] text-muted-foreground">{f.a}</p>
              </details>
            ))}
          </div>
        </div>
      </Frame>
    </section>
  );
}

/* ---------------------------------------------------------------------- closing */

function Closing({ tint }: { tint: string | null }) {
  return (
    <section className="border-t border-border/70">
      <Frame className="py-14 sm:py-16">
        <div
          className="relative isolate overflow-hidden rounded-2xl border border-border/70 bg-surface px-6 py-10 text-center sm:px-10 sm:py-12"
          style={tint ? ({ "--tint": tint } as CSSProperties) : undefined}
        >
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 -z-10 opacity-45 dark:opacity-35"
            style={{
              background:
                "radial-gradient(70% 100% at 50% 0%, color-mix(in srgb, var(--tint, var(--primary)) 20%, transparent), transparent 72%)",
            }}
          />
          <div className="mx-auto flex max-w-lg flex-col items-center">
            <Mascot size={80} />
            <H2 className="mt-4">Start your logbook</H2>
            <p className="mt-2.5 text-sm leading-[1.7] text-muted-foreground sm:text-[15px]">
              Free, no ads, automatic tracking when you want it, and full JSON/CSV exports whenever you leave.
            </p>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              <PrimaryLink href="/signup">Create a free account</PrimaryLink>
              <SecondaryLink href="/titles">Browse Japanese titles</SecondaryLink>
            </div>
          </div>
        </div>
      </Frame>
    </section>
  );
}

/* ----------------------------------------------------------------------- footer */

function SiteFooter() {
  const col = "grid content-start gap-2.5 text-muted-foreground";
  const link = "transition-colors hover:text-foreground";
  return (
    <footer className="border-t border-border/70">
      <Frame className="py-12">
        <div className="grid grid-cols-2 gap-x-8 gap-y-10 text-sm sm:grid-cols-4 lg:grid-cols-[minmax(0,1.6fr)_repeat(3,minmax(0,1fr))]">
          <div className="col-span-2 sm:col-span-4 lg:col-span-1">
            <Wordmark markSize={14} textClassName="text-[15px] font-semibold" />
            <p className="mt-3 max-w-xs text-xs leading-[1.7] text-muted-foreground">
              A quiet logbook for everything you watch, read, and listen to in Japanese.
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
        <p className="mt-10 text-xs leading-[1.7] text-dim">
          Metadata &amp; cover art from{" "}
          <a href="https://anilist.co" className="underline-offset-4 hover:underline" rel="noopener" target="_blank">
            AniList
          </a>
          , VNDB, Jiten.moe, Syosetu, Kakuyomu, MangaDex, Aozora Bunko, BOOTH, DLsite, Bookmeter, TMDB &amp; Google Books.
        </p>
      </Frame>
    </footer>
  );
}
