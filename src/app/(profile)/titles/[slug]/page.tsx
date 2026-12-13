import { cache } from "react";
import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import { ExternalLink } from "lucide-react";
import { formatDuration, formatNumber } from "@/lib/format";
import { MEDIA_TYPE_META, SOURCE_LABELS, UNIT_LABELS } from "@/lib/media";
import { existingItemsFor, getTitleComparison, type TitleComparison } from "@/lib/learner-picks";
import { getSession } from "@/lib/session";
import { absoluteUrl, breadcrumbs, JsonLd, SCHEMA_TYPE } from "@/lib/seo";
import {
  MIN_FOR_AVERAGE,
  getPublicTitle,
  getTitleStats,
  isAdult,
  isIndexable,
  jitenOf,
  listPublicTitles,
  parseTitleParam,
  titlePath,
} from "@/lib/titles";
import { DiscoverTile } from "@/components/discover/discover-tile";
import { Panel } from "@/components/layout/panel";
import { ExternalLinks, safeLinks } from "@/components/media/external-links";
import { JitenCard } from "@/components/media/jiten-card";
import { isVndbImage, Poster, shouldBypassImageOptimizer } from "@/components/media/poster";
import { TmdbLogo } from "@/components/media/tmdb-logo";
import { StatStrip } from "@/components/stats/stat-strip";

// Community difficulty votes are 1-5 (src/components/media/difficulty-vote.tsx).
const DIFFICULTY_LABELS = ["Very easy", "Easy", "Just right", "Hard", "Very hard"];

/** "Easier than 78% of anime", or the other way round when it's on the hard side. */
function comparedLine(share: number, more: string, less: string, plural: string): string {
  return share >= 50 ? `${more} than ${share}% of ${plural}` : `${less} than ${100 - share}% of ${plural}`;
}

// Characters per hour. Rough bands, labelled as such on the page.
const SPEEDS = [
  { cph: 5_000, label: "Starting out" },
  { cph: 10_000, label: "Comfortable" },
  { cph: 20_000, label: "Fluent" },
];

const load = cache(async (param: string) => {
  const id = parseTitleParam(param);
  if (!id) return null;
  const item = await getPublicTitle(id);
  if (!item) return null;
  return { item, stats: await getTitleStats(id) };
});

function hoursLabel(hours: number): string {
  if (hours < 1) return `${Math.max(1, Math.round(hours * 60))} min`;
  return hours < 10 ? `${hours.toFixed(1)} h` : `${formatNumber(Math.round(hours))} h`;
}

function summary(item: NonNullable<Awaited<ReturnType<typeof load>>>["item"], stats: Awaited<ReturnType<typeof getTitleStats>>): string {
  const meta = MEDIA_TYPE_META[item.type];
  const jiten = jitenOf(item);
  const parts = [`${item.title}${item.titleNative ? ` (${item.titleNative})` : ""} is a ${meta.label.toLowerCase()}${item.year ? ` from ${item.year}` : ""}.`];
  if (jiten?.characterCount) {
    parts.push(`About ${formatNumber(jiten.characterCount)} characters of Japanese, roughly ${hoursLabel(jiten.characterCount / 10_000)} at 10,000 characters an hour.`);
  }
  if (stats.learners > 0) {
    parts.push(`${stats.learners} ${stats.learners === 1 ? "learner has" : "learners have"} logged ${formatDuration(stats.seconds)} on it with immersionlog.`);
  } else {
    parts.push("Track your time and progress on it with immersionlog.");
  }
  return parts.join(" ");
}

export async function generateMetadata(props: PageProps<"/titles/[slug]">): Promise<Metadata> {
  const { slug } = await props.params;
  const data = await load(slug);
  if (!data) return { title: "Title not found", robots: { index: false } };
  const { item, stats } = data;
  const path = titlePath(item);
  const description = summary(item, stats);
  const title = `${item.title} in Japanese: difficulty and time to finish`;
  return {
    title,
    description,
    alternates: { canonical: path },
    robots: isIndexable(item, stats) ? undefined : { index: false, follow: true },
    openGraph: { title, description, url: path, type: "website", siteName: "immersionlog" },
    twitter: { card: "summary_large_image", title, description },
  };
}

export default async function TitlePage(props: PageProps<"/titles/[slug]">) {
  const { slug } = await props.params;
  const data = await load(slug);
  if (!data) notFound();
  const { item, stats } = data;

  // One URL per title: old or bare-id links land on the current slug.
  const path = titlePath(item);
  if (`/titles/${slug}` !== path) permanentRedirect(path);

  const session = await getSession();
  const signedIn = !!session;
  const meta = MEDIA_TYPE_META[item.type];
  const jiten = jitenOf(item);
  const chars = jiten?.characterCount ?? null;
  const links = safeLinks(item.metadata?.links, item.externalUrl);
  const jitenUrl = safeLinks(item.metadata?.links).find(([s]) => s === "jiten")?.[1] ?? (item.source === "jiten" ? item.externalUrl : null);
  const related = (await listPublicTitles({ type: item.type, excludeId: item.id, limit: 8 })).filter((r) => !isAdult(r));
  // The source's own key art (AniList banners), when there is one. Adult covers are blurred
  // by their URL fragment and banners don't carry it, so those titles go without.
  const banner = item.bannerUrl && !isAdult(item) ? item.bannerUrl : null;

  const comparison: TitleComparison | null = jiten ? await getTitleComparison(jiten, item.type) : null;
  const easierItems = comparison ? await existingItemsFor(comparison.easier) : new Map();
  const speech = comparison?.slowerThan != null ? (jiten?.speechSpeed ?? null) : null;

  const communityDifficulty = stats.difficulty.average != null ? DIFFICULTY_LABELS[Math.round(stats.difficulty.average) - 1] : null;

  const stripStats = [
    ...(item.totalAmount && item.totalUnit ? [{ label: "Length", value: `${formatNumber(item.totalAmount)} ${UNIT_LABELS[item.totalUnit]}` }] : []),
    ...(jiten?.characterCount ? [{ label: "Characters", value: formatNumber(jiten.characterCount) }] : []),
    ...(jiten?.uniqueKanji ? [{ label: "Unique kanji", value: formatNumber(jiten.uniqueKanji) }] : []),
    { label: "Learners", value: formatNumber(stats.learners), hint: stats.learners ? `${formatDuration(stats.seconds)} logged` : "be the first" },
  ].slice(0, 4);

  const additionalProperty = [
    ...(jiten?.characterCount ? [{ "@type": "PropertyValue", name: "Japanese characters", value: jiten.characterCount }] : []),
    ...(jiten?.uniqueKanji ? [{ "@type": "PropertyValue", name: "Unique kanji", value: jiten.uniqueKanji }] : []),
    ...(jiten?.wordCount ? [{ "@type": "PropertyValue", name: "Words", value: jiten.wordCount }] : []),
    ...(jiten?.difficulty != null ? [{ "@type": "PropertyValue", name: "Jiten difficulty", value: `${jiten.difficulty.toFixed(1)} / 5` }] : []),
    ...(stats.learners > 0 ? [{ "@type": "PropertyValue", name: "Learners tracked on immersionlog", value: stats.learners }] : []),
  ];

  const titleFaq: { q: string; a: string }[] = [
    {
      q: `How long does it take to ${meta.group === "listening" ? "watch" : "read"} ${item.title} in Japanese?`,
      a: chars
        ? `${item.title} has about ${formatNumber(chars)} Japanese characters: roughly ${hoursLabel(chars / 5_000)} starting out (5,000 chars/hr), ${hoursLabel(chars / 10_000)} at a comfortable pace (10,000 chars/hr), or ${hoursLabel(chars / 20_000)} at fluent speed (20,000 chars/hr).${stats.avgSecondsToFinish ? ` Learners who marked it finished on immersionlog averaged ${formatDuration(stats.avgSecondsToFinish)}.` : ""}`
        : stats.avgSecondsToFinish
          ? `Learners who marked ${item.title} finished on immersionlog logged an average of ${formatDuration(stats.avgSecondsToFinish)}.`
          : `${item.totalAmount && item.totalUnit ? `${item.title} spans ${formatNumber(item.totalAmount)} ${UNIT_LABELS[item.totalUnit]}. ` : ""}Your total depends on your pace and lookup frequency — log sessions on immersionlog to measure your own time.`,
    },
    {
      q: `How hard is ${item.title} for Japanese learners?`,
      a:
        communityDifficulty || jiten?.difficulty != null || jiten?.uniqueKanji
          ? [
              communityDifficulty ? `Learners rate ${item.title} as ${communityDifficulty.toLowerCase()} (${stats.difficulty.count} votes).` : null,
              jiten?.difficulty != null ? `Jiten.moe estimates its difficulty at ${jiten.difficulty.toFixed(1)} out of 5.` : null,
              comparison?.easierThan != null ? `That makes it ${comparedLine(comparison.easierThan, "easier", "harder", comparison.typePlural)} on Jiten.moe.` : null,
              jiten?.uniqueKanji ? `It uses about ${formatNumber(jiten.uniqueKanji)} unique kanji.` : null,
            ]
              .filter(Boolean)
              .join(" ")
          : `${item.title} does not have enough learner difficulty ratings yet (minimum ${MIN_FOR_AVERAGE} votes). Track it on immersionlog to add your vote after immersing with it.`,
    },
    {
      q: `How do I track ${item.title} in Japanese?`,
      a: `Add ${item.title} to your free immersionlog library, start the session timer (or log minutes and episodes/pages/characters afterward), and see your hours, reading speed, and progress over time alongside ${stats.learners > 0 ? `${stats.learners} other learners` : "the community"}.`,
    },
  ];

  const schema = {
    "@context": "https://schema.org",
    "@type": SCHEMA_TYPE[item.type],
    name: item.title,
    ...(item.titleNative ? { alternateName: item.titleNative } : {}),
    ...(item.description ? { description: item.description } : {}),
    ...(item.coverUrl && !isAdult(item) ? { image: item.coverUrl } : {}),
    ...(item.year ? { datePublished: String(item.year) } : {}),
    inLanguage: "ja",
    url: absoluteUrl(path),
    ...(links.length ? { sameAs: links.map(([, u]) => u) } : {}),
    ...(additionalProperty.length ? { additionalProperty } : {}),
  };

  return (
    <div className="mx-auto grid max-w-4xl gap-8">
      <JsonLd
        data={[
          schema,
          {
            "@context": "https://schema.org",
            "@type": "FAQPage",
            mainEntity: titleFaq.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
          },
          breadcrumbs([
            { name: "immersionlog", path: "/" },
            { name: "Titles", path: "/titles" },
            { name: item.title, path },
          ]),
        ]}
      />

      <nav aria-label="Breadcrumb" className="text-meta text-dim">
        <Link href="/titles" className="hover:text-foreground">
          Titles
        </Link>{" "}
        / <span>{meta.label}</span>
      </nav>

      <div>
        {/* The same key-art banner as /media/[id]: the art fades into the page under the title. */}
        {banner && (
          <div className="relative h-36 overflow-hidden rounded-2xl bg-muted sm:h-56">
            <Image
              src={banner}
              alt=""
              fill
              priority
              sizes="(min-width: 896px) 896px, 100vw"
              unoptimized={shouldBypassImageOptimizer(banner)}
              referrerPolicy={isVndbImage(banner) ? "no-referrer" : undefined}
              className="object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-background via-background/55 via-35% to-transparent" />
          </div>
        )}

        {/* With a banner, the poster rises into it the way it does on /media/[id]; the text
            column is pushed back down so it starts under the art. */}
        <header className={banner ? "relative -mt-16 flex gap-5 sm:-mt-24 sm:px-6" : "flex gap-5"}>
          <div className="w-28 shrink-0 sm:w-40">
            <Poster src={item.coverUrl} title={item.title} type={item.type} sizes="160px" priority />
          </div>
          <div className={banner ? "min-w-0 flex-1 pt-16 sm:pt-24" : "min-w-0 flex-1"}>
            <p className="text-meta text-dim">
              {meta.label}
              {item.year ? ` · ${item.year}` : ""}
            </p>
            <h1 className="mt-1 text-2xl font-semibold sm:text-4xl">{item.title}</h1>
            {item.titleNative && (
              <p className="mt-1 text-base text-muted-foreground sm:text-lg" lang="ja">
                {item.titleNative}
              </p>
            )}
            <p className="mt-4 max-w-prose text-sm leading-relaxed text-muted-foreground">{summary(item, stats)}</p>
            <div className="mt-5 flex flex-wrap items-center gap-3">
              {signedIn ? (
                <Link
                  href={`/media/${item.id}`}
                  className="inline-flex h-10 items-center rounded-sm bg-primary px-4 text-sm font-semibold text-primary-foreground hover:opacity-90"
                >
                  Open in your library
                </Link>
              ) : (
                <Link
                  href={`/signup?next=${encodeURIComponent(`/media/${item.id}`)}`}
                  className="inline-flex h-10 items-center rounded-sm bg-primary px-4 text-sm font-semibold text-primary-foreground hover:opacity-90"
                >
                  Track it on immersionlog
                </Link>
              )}
              {item.externalUrl && (
                <a
                  href={item.externalUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
                >
                  {item.source === "tmdb" ? <TmdbLogo className="h-3.5 w-auto" /> : SOURCE_LABELS[item.source]}
                  <ExternalLink className="size-3" />
                </a>
              )}
            </div>
          </div>
        </header>
      </div>

      <StatStrip stats={stripStats} />

      {/* The same Jiten.moe card as the media page, read-only: every stat Jiten has for it. */}
      {jiten && (
        <Panel title="Jiten.moe">
          <JitenCard mediaItemId={item.id} stats={jiten} deckUrl={jitenUrl} defaultQuery={item.titleNative ?? item.title} readOnly />
        </Panel>
      )}

      {chars ? (
        <Panel title="How long it takes to read" description={`${formatNumber(chars)} characters, by reading speed`}>
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-meta text-dim">
                <th className="pb-2 font-normal">Reading speed</th>
                <th className="pb-2 font-normal">Characters an hour</th>
                <th className="pb-2 text-right font-normal">Time</th>
              </tr>
            </thead>
            <tbody>
              {SPEEDS.map((s) => (
                <tr key={s.cph} className="border-t border-border">
                  <td className="py-2">{s.label}</td>
                  <td className="py-2 tabular-nums">{formatNumber(s.cph)}</td>
                  <td className="py-2 text-right font-medium tabular-nums">{hoursLabel(chars / s.cph)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-3 text-meta text-dim">
            Rough bands. Your own speed shows up in your stats once you log a few reading sessions with a character count.
            Character count from{" "}
            <a href="https://jiten.moe" target="_blank" rel="noreferrer" className="underline hover:text-foreground">
              Jiten.moe
            </a>
            .
          </p>
        </Panel>
      ) : null}

      {(communityDifficulty || jiten?.difficulty != null || speech != null || stats.avgSecondsToFinish != null || stats.finished > 0) && (
        <Panel title="Difficulty and time to finish">
          <dl className="grid gap-3 text-sm sm:grid-cols-2">
            {communityDifficulty && (
              <div>
                <dt className="text-meta text-dim">Learners rate it</dt>
                <dd className="font-medium">
                  {communityDifficulty} <span className="text-dim">({stats.difficulty.count} votes)</span>
                </dd>
              </div>
            )}
            {jiten?.difficulty != null && (
              <div>
                <dt className="text-meta text-dim">Jiten.moe estimate</dt>
                <dd className="font-medium tabular-nums">{jiten.difficulty.toFixed(1)} / 5</dd>
                {comparison?.easierThan != null && (
                  <dd className="text-meta text-dim">{comparedLine(comparison.easierThan, "Easier", "Harder", comparison.typePlural)}</dd>
                )}
              </div>
            )}
            {speech != null && comparison?.slowerThan != null && (
              <div>
                <dt className="text-meta text-dim">Speech speed</dt>
                <dd className="font-medium tabular-nums">{Math.round(speech)} mora/min</dd>
                <dd className="text-meta text-dim">{comparedLine(comparison.slowerThan, "Slower", "Faster", comparison.typePlural)}</dd>
              </div>
            )}
            {stats.avgSecondsToFinish != null && (
              <div>
                <dt className="text-meta text-dim">Average time to finish</dt>
                <dd className="font-medium">{formatDuration(stats.avgSecondsToFinish)}</dd>
              </div>
            )}
            {stats.finished > 0 && (
              <div>
                <dt className="text-meta text-dim">Finished it</dt>
                <dd className="font-medium">
                  {stats.finished} {stats.finished === 1 ? "learner" : "learners"}
                </dd>
              </div>
            )}
          </dl>
          {stats.avgSecondsToFinish == null && stats.finished > 0 && (
            <p className="mt-3 text-meta text-dim">An average time to finish appears once {MIN_FOR_AVERAGE} learners have finished it.</p>
          )}
        </Panel>
      )}

      {comparison && comparison.easier.length >= 3 && (
        <section>
          <h2 className="text-h3 font-semibold">Similar titles at an easier difficulty</h2>
          <ul className="mt-3 grid grid-cols-3 gap-4 sm:grid-cols-4 md:grid-cols-8">
            {comparison.easier.map((p) => {
              const meta = p.difficulty != null ? `Difficulty ${p.difficulty.toFixed(1)}/5` : undefined;
              const existing = easierItems.get(p.deckId);
              // Its own public page when there is one; otherwise a signed-in visitor adds it the
              // way Discover does, and anyone else gets Jiten's page for it.
              if (!existing && signedIn) {
                return (
                  <li key={p.deckId}>
                    <DiscoverTile item={p.result} meta={meta} />
                  </li>
                );
              }
              const tile = (
                <>
                  <Poster src={p.result.coverUrl} title={p.result.title} type={p.result.mediaType} sizes="120px" />
                  <span className="mt-1.5 line-clamp-2 h-10 text-h3 leading-snug font-semibold group-hover:text-primary">{existing?.title ?? p.result.title}</span>
                  {meta && <span className="block truncate text-meta text-dim">{meta}</span>}
                </>
              );
              return (
                <li key={p.deckId}>
                  {existing ? (
                    <Link href={titlePath(existing)} className="group block">
                      {tile}
                    </Link>
                  ) : (
                    <a href={p.result.externalUrl ?? "#"} target="_blank" rel="noreferrer" className="group block">
                      {tile}
                    </a>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {item.description && (
        <section>
          <h2 className="text-h3 font-semibold">About</h2>
          <p className="mt-2 max-w-prose text-sm leading-relaxed text-muted-foreground">{item.description}</p>
          {links.length > 0 && (
            <div className="mt-3">
              <ExternalLinks links={links} />
            </div>
          )}
        </section>
      )}

      <section aria-labelledby="title-faq">
        <h2 id="title-faq" className="text-h3 font-semibold">Quick answers</h2>
        <dl className="mt-3 grid gap-4 rounded-lg border border-border bg-surface p-5 text-sm">
          {titleFaq.map((f) => (
            <div key={f.q}>
              <dt className="font-medium text-foreground">{f.q}</dt>
              <dd className="mt-1 max-w-prose leading-relaxed text-muted-foreground">{f.a}</dd>
            </div>
          ))}
        </dl>
      </section>

      {!signedIn && (
        <Panel>
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
            <div className="min-w-0 flex-1">
              <h2 className="text-h3 font-semibold">Reading or watching this in Japanese?</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                immersionlog counts your hours, characters read and streak across everything you consume in Japanese. Free.
              </p>
            </div>
            <Link
              href={`/signup?next=${encodeURIComponent(`/media/${item.id}`)}`}
              className="inline-flex h-10 shrink-0 items-center justify-center rounded-sm bg-primary px-4 text-sm font-semibold text-primary-foreground hover:opacity-90"
            >
              Start tracking
            </Link>
          </div>
        </Panel>
      )}

      {related.length > 0 && (
        <section>
          <h2 className="text-h3 font-semibold">More {meta.label.toLowerCase()} on immersionlog</h2>
          <ul className="mt-3 grid grid-cols-3 gap-4 sm:grid-cols-4 md:grid-cols-8">
            {related.map((r) => (
              <li key={r.id}>
                <Link href={titlePath(r)} className="group grid gap-1.5">
                  <Poster src={r.coverUrl} title={r.title} type={r.type} sizes="120px" />
                  <span className="line-clamp-2 text-xs group-hover:text-foreground">{r.title}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
