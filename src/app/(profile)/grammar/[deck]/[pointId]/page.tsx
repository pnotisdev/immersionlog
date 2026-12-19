import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { formatDueIn } from "@/lib/format";
import { CONTRAST_GROUPS } from "@/lib/grammar/contrasts";
import { deckPath, getDeck, getPoint, pointPath } from "@/lib/grammar/decks";
import { isMarkedKnown } from "@/lib/grammar/srs";
import type { GrammarPoint } from "@/lib/grammar/types";
import { LESSONS, lessonPath } from "@/lib/grammar-guide";
import { getPointProgress } from "@/lib/grammar-queries";
import { absoluteUrl, breadcrumbs, JsonLd } from "@/lib/seo";
import { getSession } from "@/lib/session";
import { GrammarExplanation } from "@/components/grammar/explanation";
import { FuriganaToggle } from "@/components/grammar/furigana-toggle";
import { PointControls } from "@/components/grammar/point-controls";
import { SentenceText } from "@/components/grammar/sentence-text";

type Props = PageProps<"/grammar/[deck]/[pointId]">;

async function resolve(props: Props): Promise<GrammarPoint | null> {
  const { deck, pointId } = await props.params;
  const point = getPoint(pointId);
  return point && point.deck === deck ? point : null;
}

/** The explanation's first paragraph as plain text, for search snippets. */
function summary(point: GrammarPoint): string {
  const first = point.explanation.split(/\n\s*\n/)[0].replace(/\*\*|`/g, "");
  return first.length > 155 ? `${first.slice(0, 152).trimEnd()}…` : first;
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const point = await resolve(props);
  if (!point) return {};
  const deck = getDeck(point.deck)!;
  const title = `${point.title} (${point.meaning}) — JLPT ${deck.level} Grammar`;
  const description = `${point.structure}. ${summary(point)}`;
  const path = pointPath(point);
  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: { title: `${title} · immersionlog`, description, url: path },
  };
}

/**
 * One grammar point: explanation, every example sentence, common learner traps,
 * contrast comparisons, grammar-course links, FAQ, and related points.
 */
export default async function PointPage(props: Props) {
  const point = await resolve(props);
  if (!point) notFound();
  const deck = getDeck(point.deck)!;
  const session = await getSession();
  const row = session ? await getPointProgress(session.user.id, point.id) : undefined;
  const now = new Date();

  const prev = deck.points[point.order - 2];
  const next = deck.points[point.order];
  const related = point.related.map(getPoint).filter((p): p is GrammarPoint => !!p);
  const path = pointPath(point);

  // Deduplicate hand-written near-miss nudges across sentences into concrete pitfalls.
  const trapsMap = new Map<string, { answer: string; nudge: string; exampleJa: string; exampleEn: string }>();
  for (const s of point.sentences) {
    for (const nm of s.nearMisses) {
      const key = `${nm.answer}::${nm.nudge}`;
      if (!trapsMap.has(key)) {
        trapsMap.set(key, {
          answer: nm.answer,
          nudge: nm.nudge,
          exampleJa: s.japanese.replace(/[{}]/g, ""),
          exampleEn: s.english,
        });
      }
      if (trapsMap.size >= 6) break;
    }
    if (trapsMap.size >= 6) break;
  }
  const traps = [...trapsMap.values()];

  const contrastGroups = CONTRAST_GROUPS.filter((g) => g.points.some((p) => p.pointId === point.id));
  const guideLessons = LESSONS.filter((l) => l.points?.includes(point.id));

  const faq: { q: string; a: string }[] = [
    {
      q: `How do you form ${point.title} in Japanese?`,
      a: `Structure: ${point.structure}. Meaning: ${point.meaning}. ${summary(point)}`,
    },
    {
      q: `What JLPT level is ${point.title}?`,
      a: `${point.title} (${point.meaning}) is part of the JLPT ${deck.level} grammar deck (${point.order} of ${deck.points.length} points in ${deck.title}).${point.register ? ` Register: ${point.register}` : ""}`,
    },
    ...(contrastGroups.length > 0
      ? [
          {
            q: `What is the difference between ${contrastGroups[0].points.map((p) => getPoint(p.pointId)?.title ?? p.pointId).join(", ")}?`,
            a: `${contrastGroups[0].blurb} ${contrastGroups[0].points
              .map((p) => `${getPoint(p.pointId)?.title ?? p.pointId}: ${p.gist}`)
              .join("; ")}.`,
          },
        ]
      : related.length > 0
        ? [
            {
              q: `How does ${point.title} relate to ${related[0].title}?`,
              a: `${point.title} means "${point.meaning}" (${point.structure}), while related point ${related[0].title} means "${related[0].meaning}" (${related[0].structure}).`,
            },
          ]
        : []),
  ];

  return (
    <article className="mx-auto grid max-w-3xl gap-8">
      <JsonLd
        data={[
          {
            "@context": "https://schema.org",
            "@type": "LearningResource",
            name: `${point.title}: ${point.meaning}`,
            description: summary(point),
            url: absoluteUrl(path),
            learningResourceType: "Grammar explanation",
            teaches: `Japanese grammar: ${point.title} (${point.meaning})`,
            educationalLevel: `JLPT ${deck.level}`,
            inLanguage: ["en", "ja"],
            isAccessibleForFree: true,
            dateModified: "2026-12-15",
            author: { "@type": "Organization", name: "immersionlog", url: absoluteUrl("/") },
            publisher: { "@type": "Organization", name: "immersionlog", url: absoluteUrl("/") },
            isPartOf: { "@type": "ItemList", name: `JLPT ${deck.level} grammar list`, url: absoluteUrl(deckPath(deck)) },
          },
          {
            "@context": "https://schema.org",
            "@type": "FAQPage",
            mainEntity: faq.map((f) => ({
              "@type": "Question",
              name: f.q,
              acceptedAnswer: { "@type": "Answer", text: f.a },
            })),
          },
          breadcrumbs([
            { name: "immersionlog", path: "/" },
            { name: `JLPT ${deck.level} grammar`, path: deckPath(deck) },
            { name: point.title, path },
          ]),
        ]}
      />

      <nav className="text-meta text-dim">
        <Link href={deckPath(deck)} className="hover:text-foreground">
          JLPT {deck.level} grammar
        </Link>{" "}
        · {point.order} of {deck.points.length}
      </nav>

      <header className="grid gap-2">
        <h1 lang="ja" className="text-4xl font-semibold sm:text-5xl">
          {point.title}
        </h1>
        <p className="text-lg text-muted-foreground">{point.meaning}</p>
        <p lang="ja" className="mt-1 w-fit rounded-sm border border-border bg-surface px-2.5 py-1 text-sm">
          {point.structure}
        </p>
        <div className="mt-2">
          {session ? (
            <PointControls
              pointId={point.id}
              progress={
                row
                  ? {
                      stage: row.stage,
                      due: row.nextReviewAt ? `next review ${formatDueIn(row.nextReviewAt, now)}` : "burned: no more reviews",
                      known: isMarkedKnown(row),
                    }
                  : null
              }
            />
          ) : (
            <p className="text-sm text-muted-foreground">
              <Link href="/signup" className="text-primary hover:underline">
                Sign up free
              </Link>{" "}
              to review this point on a spaced schedule.
            </p>
          )}
        </div>
      </header>

      <GrammarExplanation markdown={point.explanation} className="max-w-prose text-[0.95rem] leading-relaxed text-muted-foreground" />
      {point.register && (
        <p className="max-w-prose border-l-2 border-primary/60 pl-3 text-sm text-muted-foreground">
          <span className="font-medium text-foreground">Register: </span>
          {point.register}
        </p>
      )}

      <section>
        <h2 className="text-2xl font-semibold">Examples</h2>
        <FuriganaToggle className="mt-2">
          <ul className="grid gap-3">
            {point.sentences.map((s) => (
              <li key={s.id} className="rounded-lg border bg-surface px-4 py-3">
                <p className="text-xl">
                  <SentenceText sentence={s} />
                </p>
                <p className="mt-0.5 text-sm text-muted-foreground">{s.english}</p>
              </li>
            ))}
          </ul>
        </FuriganaToggle>
      </section>

      {traps.length > 0 && (
        <section className="grid gap-3">
          <h2 className="text-2xl font-semibold">Common mistakes &amp; nuance</h2>
          <ul className="grid gap-2.5 border-y border-border py-3">
            {traps.map((t, idx) => (
              <li key={`${t.answer}-${idx}`} className="grid gap-1 text-sm">
                <p className="text-muted-foreground">
                  <span lang="ja" className="mr-1.5 rounded bg-muted px-1.5 py-0.5 font-medium text-foreground">
                    Not {t.answer}
                  </span>
                  {t.nudge}
                </p>
                <p className="text-xs text-dim">
                  <span lang="ja">{t.exampleJa}</span> · {t.exampleEn}
                </p>
              </li>
            ))}
          </ul>
        </section>
      )}

      {contrastGroups.length > 0 && (
        <section className="grid gap-4">
          <h2 className="text-2xl font-semibold">Compare with similar grammar</h2>
          {contrastGroups.map((g) => (
            <div key={g.id} className="grid gap-3 rounded-lg border border-border bg-surface p-4">
              <div>
                <h3 lang="ja" className="text-base font-medium text-foreground">
                  {g.title}
                </h3>
                <p className="mt-0.5 text-xs text-muted-foreground">{g.blurb}</p>
              </div>
              <dl className="grid gap-2 border-t border-border/70 pt-3 text-sm">
                {g.points.map((gp) => {
                  const target = getPoint(gp.pointId);
                  return (
                    <div key={gp.pointId} className="flex flex-wrap items-baseline gap-x-2">
                      <dt className="min-w-20 font-medium text-foreground">
                        {target && target.id !== point.id ? (
                          <Link href={pointPath(target)} lang="ja" className="text-primary hover:underline">
                            {target.title}
                          </Link>
                        ) : (
                          <span lang="ja">{target?.title ?? gp.pointId}</span>
                        )}
                      </dt>
                      <dd className="text-muted-foreground">{gp.gist}</dd>
                    </div>
                  );
                })}
              </dl>
              {g.questions.length > 0 && (
                <ul className="grid gap-2 border-t border-border/70 pt-3 text-xs">
                  {g.questions.slice(0, 3).map((q, qi) => (
                    <li key={qi} className="grid gap-0.5">
                      <p lang="ja" className="font-medium text-foreground">
                        {q.japanese.replace(/[{}]/g, "")}
                      </p>
                      <p className="text-muted-foreground">
                        {q.english} — {q.why}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ))}
        </section>
      )}

      {guideLessons.length > 0 && (
        <section className="grid gap-2.5">
          <h2 className="text-2xl font-semibold">In the grammar course</h2>
          <ul className="grid gap-2">
            {guideLessons.map((lesson) => (
              <li key={lesson.slug}>
                <Link
                  href={lessonPath(lesson)}
                  className="group block rounded-lg border border-border bg-surface px-4 py-3 transition-colors hover:border-primary/50"
                >
                  <p className="text-sm font-medium text-foreground group-hover:text-primary">{lesson.title}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">{lesson.description}</p>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {related.length > 0 && (
        <section>
          <h2 className="text-2xl font-semibold">Related points</h2>
          <ul className="mt-3 flex flex-wrap gap-2">
            {related.map((r) => (
              <li key={r.id}>
                <Link href={pointPath(r)} className="inline-flex items-baseline gap-2 rounded-sm border px-3 py-1.5 text-sm hover:border-primary/50">
                  <span lang="ja" className="font-medium">
                    {r.title}
                  </span>
                  <span className="text-muted-foreground">{r.meaning}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="grid gap-3">
        <h2 className="text-2xl font-semibold">Quick answers</h2>
        <dl className="grid gap-4 border-y border-border py-4 text-sm">
          {faq.map((f) => (
            <div key={f.q}>
              <dt className="font-medium text-foreground">{f.q}</dt>
              <dd className="mt-1 leading-relaxed text-muted-foreground">{f.a}</dd>
            </div>
          ))}
        </dl>
      </section>

      <nav className="flex flex-wrap justify-between gap-3 border-t border-border pt-5 text-sm">
        {prev ? (
          <Link href={pointPath(prev)} className="group flex items-center gap-2">
            <ArrowLeft className="size-4 text-dim" />
            <span lang="ja" className="group-hover:text-primary">
              {prev.title}
            </span>
          </Link>
        ) : (
          <span />
        )}
        {next && (
          <Link href={pointPath(next)} className="group flex items-center gap-2">
            <span lang="ja" className="group-hover:text-primary">
              {next.title}
            </span>
            <ArrowRight className="size-4 text-dim" />
          </Link>
        )}
      </nav>
    </article>
  );
}
