import { cache, type CSSProperties } from "react";
import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import { ExternalLink } from "lucide-react";
import { coverTint } from "@/lib/cover-tint";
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
import { Rail } from "@/components/media/scroll-rail";
import { TmdbLogo } from "@/components/media/tmdb-logo";
import { StatStrip } from "@/components/stats/stat-strip";
import { cn } from "@/lib/utils";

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
  // Without key art, the cover itself fills the banner, blurred into a wash of its own
  // colours (the way ArtBanner treats portrait covers on profiles).
  const coverArt = !banner && item.coverUrl && !isAdult(item) ? item.coverUrl : null;
  const art = banner ?? coverArt;

  const [comparison, tint]: [TitleComparison | null, string | null] = await Promise.all([
    jiten ? getTitleComparison(jiten, item.type) : null,
    isAdult(item) ? null : coverTint(item.coverUrl),
  ]);
  const easierItems = comparison ? await existingItemsFor(comparison.easier) : new Map();
  const speech = comparison?.slowerThan != null ? (jiten?.speechSpeed ?? null) : null;

  const communityDifficulty = stats.difficulty.average != null ? DIFFICULTY_LABELS[Math.round(stats.difficulty.average) - 1] : null;

  const stripStats = [
    ...(item.totalAmount && item.totalUnit ? [{ label: "Length", value: `${formatNumber(item.totalAmount)} ${UNIT_LABELS[item.totalUnit]}` }] : []),
    // The hero size only while it fits a phone's half-width cell: seven digits and up get cut off there.
    ...(jiten?.characterCount ? [{ label: "Characters", value: formatNumber(jiten.characterCount), hero: jiten.characterCount < 1_000_000 }] : []),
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

  const showDifficulty = !!(communityDifficulty || jiten?.difficulty != null || speech != null || stats.avgSecondsToFinish != null || stats.finished > 0);

  return (
    // isolate: the cover wash sits at z -10 inside this page, never behind the layout's own background.
    <div className="relative isolate mx-auto grid max-w-5xl gap-10" style={tint ? ({ "--tint": tint } as CSSProperties) : undefined}>
      {tint && <div aria-hidden className="cover-wash pointer-events-none absolute inset-x-0 -top-10 -z-10 h-[42rem]" />}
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

      <nav aria-label="Breadcrumb" className="-mb-4 text-meta text-dim">
        <Link href="/titles" className="hover:text-foreground">
          Titles
        </Link>{" "}
        / <span>{meta.label}</span>
      </nav>

      <div>
        {/* Key art (or the blurred cover) dissolving into the page, rather than a box with a
            fade to a flat colour: with the cover wash behind it there is no seam. */}
        {art && (
          <div className="relative h-44 overflow-hidden rounded-2xl [mask-image:linear-gradient(to_bottom,black_45%,transparent)] sm:h-72">
            {banner ? (
              <Image
                src={banner}
                alt=""
                fill
                priority
                sizes="(min-width: 1024px) 1024px, 100vw"
                unoptimized={shouldBypassImageOptimizer(banner)}
                referrerPolicy={isVndbImage(banner) ? "no-referrer" : undefined}
                className="object-cover"
              />
            ) : (
              <Image
                src={coverArt!}
                alt=""
                fill
                priority
                sizes="240px"
                unoptimized={shouldBypassImageOptimizer(coverArt!)}
                referrerPolicy={isVndbImage(coverArt!) ? "no-referrer" : undefined}
                className="scale-125 object-cover opacity-70 blur-2xl saturate-150 dark:opacity-35 dark:saturate-200"
              />
            )}
          </div>
        )}

        {/* With art, the poster rises into it; the text column is pushed back down so it starts under the art. */}
        <header className={art ? "relative -mt-20 flex gap-5 sm:-mt-36 sm:gap-8 sm:px-8" : "flex gap-5 sm:gap-8"}>
          <div className="w-32 shrink-0 sm:w-52">
            <Poster src={item.coverUrl} title={item.title} type={item.type} sizes="208px" priority className="cover-glow" />
          </div>
          <div className={art ? "min-w-0 flex-1 pt-20 sm:pt-36" : "min-w-0 flex-1"}>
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

      {(showDifficulty || chars) && (
        <div className={cn("grid gap-10", showDifficulty && chars && "lg:grid-cols-2")}>
          {showDifficulty && (
            <Panel plain title="Difficulty and time to finish">
              <dl className="grid gap-x-6 gap-y-5 sm:grid-cols-2">
                {communityDifficulty && (
                  <div>
                    <dt className="text-meta text-dim">Learners rate it</dt>
                    <dd className="mt-0.5 text-h2 font-semibold">{communityDifficulty}</dd>
                    <dd className="text-meta text-dim">{stats.difficulty.count} votes</dd>
                  </div>
                )}
                {jiten?.difficulty != null && (
                  <div>
                    <dt className="text-meta text-dim">Jiten.moe estimate</dt>
                    <dd className="mt-0.5 text-h2 font-semibold tabular-nums">{jiten.difficulty.toFixed(1)} / 5</dd>
                    {comparison?.easierThan != null && (
                      <dd className="text-meta text-dim">{comparedLine(comparison.easierThan, "Easier", "Harder", comparison.typePlural)}</dd>
                    )}
                  </div>
                )}
                {speech != null && comparison?.slowerThan != null && (
                  <div>
                    <dt className="text-meta text-dim">Speech speed</dt>
                    <dd className="mt-0.5 text-h2 font-semibold tabular-nums">{Math.round(speech)} mora/min</dd>
                    <dd className="text-meta text-dim">{comparedLine(comparison.slowerThan, "Slower", "Faster", comparison.typePlural)}</dd>
                  </div>
                )}
                {stats.avgSecondsToFinish != null && (
                  <div>
                    <dt className="text-meta text-dim">Average time to finish</dt>
                    <dd className="mt-0.5 text-h2 font-semibold">{formatDuration(stats.avgSecondsToFinish)}</dd>
                  </div>
                )}
                {stats.finished > 0 && (
                  <div>
                    <dt className="text-meta text-dim">Finished it</dt>
                    <dd className="mt-0.5 text-h2 font-semibold">
                      {stats.finished} {stats.finished === 1 ? "learner" : "learners"}
                    </dd>
                  </div>
                )}
              </dl>
              {stats.avgSecondsToFinish == null && stats.finished > 0 && (
                <p className="mt-4 text-meta text-dim">An average time to finish appears once {MIN_FOR_AVERAGE} learners have finished it.</p>
              )}
            </Panel>
          )}

          {chars ? (
            <Panel plain title="How long it takes to read" description={`${formatNumber(chars)} characters, by reading speed`}>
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
        </div>
      )}

      {comparison && comparison.easier.length >= 3 && (
        <Rail title="Similar titles at an easier difficulty">
          {comparison.easier.map((p) => {
            const meta = p.difficulty != null ? `Difficulty ${p.difficulty.toFixed(1)}/5` : undefined;
            const existing = easierItems.get(p.deckId);
            // Its own public page when there is one; otherwise a signed-in visitor adds it the
            // way Discover does, and anyone else gets Jiten's page for it.
            if (!existing && signedIn) {
              return <DiscoverTile key={p.deckId} item={p.result} meta={meta} className="w-[152px] shrink-0" />;
            }
            const tile = (
              <>
                <Poster src={p.result.coverUrl} title={p.result.title} type={p.result.mediaType} sizes="152px" />
                <span className="mt-1.5 line-clamp-2 h-10 text-h3 leading-snug font-semibold group-hover:text-primary">{existing?.title ?? p.result.title}</span>
                {meta && <span className="block truncate text-meta text-dim">{meta}</span>}
              </>
            );
            return existing ? (
              <Link key={p.deckId} href={titlePath(existing)} className="group block w-[152px] shrink-0">
                {tile}
              </Link>
            ) : (
              <a key={p.deckId} href={p.result.externalUrl ?? "#"} target="_blank" rel="noreferrer" className="group block w-[152px] shrink-0">
                {tile}
              </a>
            );
          })}
        </Rail>
      )}

      {/* The same Jiten.moe card as the media page, read-only: every stat Jiten has for it. */}
      {jiten && (
        <Panel plain title="Jiten.moe">
          <JitenCard mediaItemId={item.id} stats={jiten} deckUrl={jitenUrl} defaultQuery={item.titleNative ?? item.title} readOnly />
        </Panel>
      )}

      {item.description && (
        <Panel plain title="About">
          <p className="max-w-prose text-sm leading-relaxed text-muted-foreground">{item.description}</p>
          {links.length > 0 && (
            <div className="mt-3">
              <ExternalLinks links={links} />
            </div>
          )}
        </Panel>
      )}

      <section aria-labelledby="title-faq">
        <h2 id="title-faq" className="section-title">
          Quick answers
        </h2>
        <dl className="mt-3 grid gap-5 text-sm">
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
        <Rail title={`More ${meta.label.toLowerCase()} on immersionlog`}>
          {related.map((r) => (
            <Link key={r.id} href={titlePath(r)} className="group block w-[152px] shrink-0">
              <Poster src={r.coverUrl} title={r.title} type={r.type} sizes="152px" />
              <span className="mt-1.5 line-clamp-2 h-10 text-h3 leading-snug font-semibold group-hover:text-primary">{r.title}</span>
            </Link>
          ))}
        </Rail>
      )}
    </div>
  );
}
