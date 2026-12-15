import Image from "next/image";
import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import { subDays } from "date-fns";
import type { Metadata } from "next";
import { ArrowRight, Download, MonitorPlay, Puzzle, Terminal } from "lucide-react";
import type { MediaType } from "@/db/schema";
import { coverTint } from "@/lib/cover-tint";
import { formatDuration, formatNumber } from "@/lib/format";
import { buildHeatmapDays, buildLandingDemo, getPreviewShelves, pickPool, type LandingDemo } from "@/lib/marketing-preview";
import { JsonLd, siteJsonLd } from "@/lib/seo";
import {
  getCommunityPulse,
  getFeaturedCommunityProfiles,
  type FeaturedCommunityProfile,
} from "@/lib/social-queries";
import { jitenOf, listPublicTitles, titlePath } from "@/lib/titles";
import { cn } from "@/lib/utils";
import { Footer } from "@/components/layout/footer";
import { Mascot } from "@/components/layout/mascot";
import { PublicNavbar } from "@/components/layout/public-navbar";
import { CatalogShowcase, type ShowcaseTitle } from "@/components/marketing/catalog-showcase";
import type { HeroSpotlightItem } from "@/components/marketing/hero-spotlight";
import { InteractiveHeroDemo } from "@/components/marketing/interactive-hero-demo";
import { ReadingSpeedChart } from "@/components/marketing/reading-speed-chart";
import { ReportChartPreview } from "@/components/marketing/report-preview";
import { Poster } from "@/components/media/poster";
import { Avatar } from "@/components/ranking/avatar";
import { Heatmap } from "@/components/stats/heatmap";

export const revalidate = 600;

export const metadata: Metadata = {
  title: { absolute: "immersionlog — Japanese Immersion Tracker & Reading Log" },
  description:
    "Track everything you watch, read and listen to in Japanese. Keep a history of your Japanese immersion, see how your reading speed changes, and find something new at your level.",
  alternates: { canonical: "/" },
};

const FAQ: { q: string; a: string }[] = [
  {
    q: "Is immersionlog free?",
    a: "Yes. Every tracker, Jiten difficulty ranking, built-in SRS deck, book club schedule, and JSON/CSV export is free, open source (MIT), and ad-free.",
  },
  {
    q: "How does automatic tracking work?",
    a: "Install the Chrome/Firefox extension (YouTube, Netflix, Crunchyroll, asbplayer, Ttsu Reader, Mokuro, Syosetu, Kakuyomu, MangaDex), drop the Lua script into mpv, or pair LunaTranslator / Textractor over WebSocket.",
  },
  {
    q: "Can I bring my lists from AniList, MAL, or VNDB?",
    a: "Yes. Import existing shelves from AniList, MyAnimeList, VNDB, LearnNatively, and Bookmeter, or bring over CSV/Toggl logs and export everything anytime.",
  },
  {
    q: "What counts as immersion vs. study?",
    a: "Shows, books, manga, visual novels, YouTube, and podcasts go into your immersion logbook. Built-in N5–N1 grammar reviews and 2,136 joyo kanji sit in a separate study lane.",
  },
  {
    q: "Do I have to make my profile public?",
    a: "No. Toggle public profiles or rankings off anytime in Settings and keep your logbook completely private.",
  },
];

type Pulse = Awaited<ReturnType<typeof getCommunityPulse>>;

const SPOTLIGHT_TYPES: MediaType[] = ["anime", "visual_novel", "light_novel", "manga"];

export default async function LandingPage() {
  const now = new Date();
  const [pulse, shelves, publicTitles, featuredProfiles] = await Promise.all([
    getCommunityPulse(subDays(now, 7)),
    getPreviewShelves(),
    listPublicTitles({ limit: 120 }),
    getFeaturedCommunityProfiles(4),
  ]);

  const pool = pickPool(shelves);
  const demo = buildLandingDemo(pool, now);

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
        speechSpeed: null,
        learners: 0,
        seconds: 0,
      });
    }
  }

  const tints = await Promise.all(rawSpotCandidates.map((c) => coverTint(c.coverUrl)));
  const spotlightItems: HeroSpotlightItem[] = rawSpotCandidates.map((c, idx) => ({
    ...c,
    tint: tints[idx] ?? null,
  }));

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
    if (showcaseMap.size >= 48) break;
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
      <PublicNavbar />

      <main className="flex-1">
        {/* 1. Headline & interactive demo */}
        <HeroSection spotlightItems={spotlightItems} pulse={pulse} tint={heroTint} />

        {/* 2. Automatic tracking */}
        <AutomaticTrackingSection />

        {/* 3. Find Japanese media at your level */}
        <DiscoverySection items={showcaseItems} />

        {/* 4. See how you've progressed */}
        <ProgressSection demo={demo} />

        {/* 5. A few real community profiles */}
        <CommunityProfilesSection profiles={featuredProfiles} />

        {/* 6. FAQ and signup */}
        <FaqAndSignupSection tint={heroTint} />
      </main>

      <Footer variant="marketing" homeHref="/" />
    </div>
  );
}

/* ------------------------------------------------------------------ primitives */

function Frame({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn("mx-auto w-full max-w-[1140px] px-5 sm:px-8", className)}>{children}</div>;
}

function SectionHeading({
  title,
  subtitle,
  action,
}: {
  title: string;
  subtitle: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div className="max-w-2xl">
        <h2 className="font-editorial text-[clamp(1.65rem,2.8vw,2.15rem)] leading-[1.16] font-medium tracking-[-0.015em] text-foreground">
          {title}
        </h2>
        <p className="mt-2 text-[15px] leading-[1.6] text-muted-foreground">{subtitle}</p>
      </div>
      {action}
    </div>
  );
}

/* ------------------------------------------- 1. Headline and interactive demo */

function HeroSection({
  spotlightItems,
  pulse,
  tint,
}: {
  spotlightItems: HeroSpotlightItem[];
  pulse: Pulse;
  tint: string | null;
}) {
  return (
    <section
      className="relative -mt-[60px] overflow-hidden pt-[92px] pb-12 sm:pt-[108px] sm:pb-14"
      style={tint ? ({ "--tint": tint } as CSSProperties) : undefined}
    >
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-[560px] overflow-hidden sm:h-[640px]">
        <Image
          src="/images/hero-study.jpg"
          alt=""
          fill
          priority
          sizes="100vw"
          className="object-cover object-right opacity-30 dark:opacity-55"
        />
        <div className="absolute inset-0 bg-gradient-to-r from-background via-background/85 to-background/25 dark:from-background/95 dark:via-background/70 dark:to-background/15" />
        <div className="absolute inset-0 bg-gradient-to-b from-background/55 via-transparent to-background dark:from-background/45 dark:via-transparent dark:to-background" />
      </div>

      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 h-80 opacity-40 dark:opacity-30"
        style={{
          background:
            "radial-gradient(68% 100% at 50% 0%, color-mix(in srgb, var(--tint, var(--primary)) 20%, transparent), transparent 72%)",
        }}
      />

      <Frame className="relative pt-4 pb-2">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-3xl">
            <p className="inline-flex flex-wrap items-center gap-2 text-xs font-medium text-muted-foreground">
              <span lang="ja" className="font-medium text-foreground">
                日本語イマージョン日記
              </span>
              {pulse.totalSeconds > 0 && (
                <>
                  <span>·</span>
                  <span className="tabular-nums">
                    {formatNumber(pulse.members)} members · {formatDuration(pulse.totalSeconds)} logged
                  </span>
                </>
              )}
            </p>

            <h1 className="font-editorial mt-3 text-[clamp(2.2rem,4.5vw,3.45rem)] leading-[1.08] font-medium tracking-[-0.02em] text-foreground">
              Track everything you watch, read and listen to in Japanese.
            </h1>
            <p className="mt-3.5 max-w-[60ch] text-[15px] leading-[1.65] text-muted-foreground sm:text-[16px]">
              Keep a history of your Japanese immersion, see how your reading speed changes, and find something new at
              your level.
            </p>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2.5 lg:pb-1">
            <Link
              href="/signup"
              className="inline-flex h-10 items-center gap-1.5 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground transition-colors hover:bg-accent-hover"
            >
              Create free account <ArrowRight className="size-3.5" />
            </Link>
            <Link
              href="/titles"
              className="inline-flex h-10 items-center rounded-md border border-line-strong bg-surface px-4 text-sm font-medium text-foreground transition-colors hover:bg-muted"
            >
              Browse titles
            </Link>
          </div>
        </div>

        <div className="mt-8 sm:mt-10">
          <InteractiveHeroDemo items={spotlightItems} />
        </div>
      </Frame>
    </section>
  );
}

/* ----------------------------------------------------- 2. Automatic tracking */

const TRACKING_METHODS = [
  {
    icon: MonitorPlay,
    title: "Browser extension",
    body: "Auto-logs YouTube (with caption difficulty), Netflix, Crunchyroll, asbplayer, Ttsu Reader, Mokuro, Syosetu, Kakuyomu, and MangaDex.",
  },
  {
    icon: Puzzle,
    title: "mpv script",
    body: "Drop immersionlog-mpv.lua into mpv for local anime and films with automatic pause and idle detection.",
  },
  {
    icon: Terminal,
    title: "Texthooker & Yomitan",
    body: "Connect LunaTranslator or Textractor over WebSocket to count characters read, reading speed, and dictionary lookups.",
  },
  {
    icon: Download,
    title: "AnkiConnect & imports",
    body: "Log daily Anki study in one click and import shelves from AniList, MAL, VNDB, LearnNatively, Bookmeter, or Toggl.",
  },
];

function AutomaticTrackingSection() {
  return (
    <section className="border-t border-border">
      <Frame className="py-12 sm:py-14">
        <SectionHeading
          title="Automatic tracking"
          subtitle="Use the extension or mpv script to log in the background, or type sessions in by hand."
        />

        <div className="mt-7 grid divide-y divide-border border-y border-border sm:grid-cols-2 sm:divide-x sm:divide-y-0 lg:grid-cols-4">
          {TRACKING_METHODS.map((item) => (
            <div key={item.title} className="py-5 sm:px-5 sm:first:pl-0 sm:last:pr-0">
              <div className="flex items-center gap-2">
                <item.icon className="size-4 text-primary" strokeWidth={1.85} aria-hidden />
                <h3 className="text-sm font-semibold text-foreground">{item.title}</h3>
              </div>
              <p className="mt-2 text-xs leading-relaxed text-muted-foreground">{item.body}</p>
            </div>
          ))}
        </div>
      </Frame>
    </section>
  );
}

/* --------------------------------------- 3. Find Japanese media at your level */

function DiscoverySection({ items }: { items: ShowcaseTitle[] }) {
  if (items.length < 4) return null;
  return (
    <section className="border-t border-border">
      <Frame className="py-12 sm:py-14">
        <SectionHeading
          title="Find Japanese media at your level"
          subtitle="Every anime, visual novel, book, and YouTube channel pairs Jiten.moe difficulty, character length, and speech speed with learner reviews."
        />
        <div className="mt-6">
          <CatalogShowcase items={items} />
        </div>
      </Frame>
    </section>
  );
}

/* ---------------------------------------------- 4. See how you've progressed */

function ProgressSection({ demo }: { demo: LandingDemo }) {
  const days = buildHeatmapDays();
  return (
    <section id="progress" className="border-t border-border bg-surface-2/40">
      <Frame className="py-12 sm:py-14">
        <SectionHeading
          title="See how you've progressed"
          subtitle="Track reading speed in characters per hour, split your hours by medium, and fill in your annual study calendar."
          action={
            <Link href="/compare" className="text-sm font-medium text-primary hover:underline hover:underline-offset-4">
              How it compares →
            </Link>
          }
        />

        <div className="mt-7 grid gap-5 lg:grid-cols-2">
          <ReadingSpeedChart />
          <ReportChartPreview report={demo.report} />
        </div>

        <div className="mt-5 rounded-lg border border-border bg-surface p-4 sm:p-5">
          <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
            <p className="text-sm font-semibold text-foreground">Annual study calendar</p>
            <p className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-xs text-muted-foreground tabular-nums">
              <span>412h this year</span>
              <span>47-day streak</span>
              <span>11.4k chars/h</span>
            </p>
          </div>
          <Heatmap days={days} minCell={3} maxCell={15} gap={3} />
        </div>
      </Frame>
    </section>
  );
}

/* ----------------------------------------- 5. A few real community profiles */

function CommunityProfilesSection({ profiles }: { profiles: FeaturedCommunityProfile[] }) {
  if (profiles.length === 0) return null;
  return (
    <section id="community" className="border-t border-border">
      <Frame className="py-12 sm:py-14">
        <SectionHeading
          title="A few real community profiles"
          subtitle="Build your own 3×3 favorites shelf, reading diary, and custom profile page — or set your account to private."
          action={
            <Link href="/signup?next=%2Franking" className="text-sm font-medium text-primary hover:underline hover:underline-offset-4">
              See all learners →
            </Link>
          }
        />

        <div className="mt-7 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {profiles.map((p) => {
            const note = p.tagline || p.bio || (p.focusTags.length > 0 ? p.focusTags.join(" · ") : "Logging Japanese immersion");
            return (
              <Link
                key={p.userId}
                href={`/u/${p.username}`}
                className="group flex flex-col justify-between rounded-lg border border-border bg-surface p-4 transition-colors hover:border-line-strong"
              >
                <div>
                  <div className="flex items-center gap-2.5">
                    <Avatar name={p.name} image={p.image} size="sm" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-foreground group-hover:text-primary">
                        {p.name}
                      </p>
                      <p className="truncate text-xs text-muted-foreground">@{p.username}</p>
                    </div>
                  </div>

                  <div className="mt-3 flex flex-wrap items-center gap-1.5 text-[11px] font-medium tabular-nums">
                    <span className="rounded bg-accent px-1.5 py-0.5 text-accent-foreground">
                      Lv {p.level.level}
                    </span>
                    <span className="text-foreground">{formatDuration(p.lifetimeSeconds)}</span>
                    {p.jlptLevel && (
                      <span className="rounded border border-border px-1.5 py-0.5 text-muted-foreground">
                        {p.jlptLevel}
                      </span>
                    )}
                  </div>

                  <p className="mt-2.5 line-clamp-2 text-xs leading-relaxed text-muted-foreground">{note}</p>
                </div>

                {p.recentCovers.length > 0 && (
                  <div className="mt-4 grid grid-cols-4 gap-1.5 border-t border-border/70 pt-3">
                    {p.recentCovers.map((c, idx) => (
                      <Poster
                        key={`${p.userId}-cover-${idx}`}
                        src={c.coverUrl}
                        title={c.title}
                        type={c.mediaType}
                        sizes="72px"
                      />
                    ))}
                  </div>
                )}
              </Link>
            );
          })}
        </div>
      </Frame>
    </section>
  );
}

/* --------------------------------------------------------- 6. FAQ and signup */

function FaqAndSignupSection({ tint }: { tint: string | null }) {
  return (
    <section id="faq" className="border-t border-border">
      <Frame className="py-12 sm:py-16">
        <div className="grid items-start gap-10 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,0.85fr)] lg:gap-12">
          <div>
            <h2 className="font-editorial text-[clamp(1.65rem,2.6vw,2rem)] leading-[1.2] font-medium tracking-[-0.015em]">
              Questions
            </h2>
            <div className="mt-5 divide-y divide-border border-y border-border">
              {FAQ.map((f) => (
                <details key={f.q} className="group">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-3.5 text-[15px] font-medium text-foreground [&::-webkit-details-marker]:hidden">
                    {f.q}
                    <span aria-hidden className="text-lg leading-none text-muted-foreground transition-transform group-open:rotate-45">
                      +
                    </span>
                  </summary>
                  <p className="pb-4 text-sm leading-[1.7] text-muted-foreground">{f.a}</p>
                </details>
              ))}
            </div>
          </div>

          <div
            className="relative isolate overflow-hidden rounded-lg border border-line-strong/80 bg-surface p-6 text-center sm:p-8"
            style={tint ? ({ "--tint": tint } as CSSProperties) : undefined}
          >
            <div
              aria-hidden
              className="pointer-events-none absolute inset-0 -z-10 opacity-45 dark:opacity-35"
              style={{
                background:
                  "radial-gradient(80% 100% at 50% 0%, color-mix(in srgb, var(--tint, var(--primary)) 22%, transparent), transparent 72%)",
              }}
            />
            <div className="mx-auto flex max-w-sm flex-col items-center">
              <Mascot size={120} />
              <h2 className="font-editorial mt-3 text-2xl font-medium tracking-tight text-foreground">
                Start your immersion log
              </h2>
              <p className="mt-2 text-sm leading-[1.65] text-muted-foreground">
                Free, open source, and ad-free. Import your existing shelves or log your first session in seconds.
              </p>
              <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
                <Link
                  href="/signup"
                  className="inline-flex h-10 items-center gap-1.5 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground transition-colors hover:bg-accent-hover"
                >
                  Create free account <ArrowRight className="size-3.5" />
                </Link>
                <Link
                  href="/login"
                  className="inline-flex h-10 items-center rounded-md border border-line-strong bg-background/80 px-4 text-sm font-medium text-foreground transition-colors hover:bg-muted"
                >
                  Sign in
                </Link>
              </div>
            </div>
          </div>
        </div>
      </Frame>
    </section>
  );
}


