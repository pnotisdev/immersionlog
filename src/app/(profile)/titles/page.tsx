import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { MEDIA_TYPES } from "@/db/schema";
import { formatDuration, formatNumber } from "@/lib/format";
import { MEDIA_TYPE_META } from "@/lib/media";
import { absoluteUrl, breadcrumbs, JsonLd } from "@/lib/seo";
import { classifyLengthBand, extractTitleTags, getVoicedVndbSet, isVoicedMetadata, jitenOf, listPublicTitles, titlePath } from "@/lib/titles";
import { type CatalogTitleGroup, TitleCatalogFilter } from "@/components/titles/title-catalog-filter";

const title = "Japanese Titles by Difficulty: Anime, Manga, VNs & Books";
const description =
  "Anime, manga, visual novels, light novels and books that learners track on immersionlog, with Jiten.moe difficulty scores, Japanese character counts, and reading-time estimates.";

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: "/titles" },
  openGraph: { title: "Japanese titles on immersionlog", description, url: "/titles" },
};

// Rebuilt at most every 10 minutes: this is a crawl entry point, not a live feed.
export const revalidate = 600;

export default async function TitlesPage() {
  const titles = await listPublicTitles({ limit: 600 });
  const vndbIds = titles
    .filter((x) => x.source === "vndb" && x.sourceId && !isVoicedMetadata(x.metadata))
    .map((x) => x.sourceId!);
  const voicedSet = await getVoicedVndbSet(vndbIds);

  const groups: CatalogTitleGroup[] = MEDIA_TYPES.map((t) => {
    const matching = titles.filter((x) => x.type === t);
    return {
      type: t,
      label: MEDIA_TYPE_META[t].label,
      items: matching.map((item) => {
        const j = jitenOf(item);
        const chars = j?.characterCount ?? (typeof item.metadata?.characterCount === "number" ? item.metadata.characterCount : null);
        const lengthMinutes = typeof item.metadata?.lengthMinutes === "number" ? item.metadata.lengthMinutes : null;
        const format = typeof item.metadata?.format === "string" ? item.metadata.format : null;
        const difficulty = j?.difficulty ?? null;
        const voiced =
          item.type === "visual_novel" &&
          (isVoicedMetadata(item.metadata) || (item.source === "vndb" && !!item.sourceId && voicedSet.has(item.sourceId)));
        const lengthBand = classifyLengthBand({
          type: item.type,
          totalAmount: item.totalAmount,
          totalUnit: item.totalUnit,
          characterCount: chars,
          lengthMinutes,
          format,
        });
        const tags = extractTitleTags(item.metadata);

        const summaryLine = [
          difficulty != null ? `${difficulty.toFixed(1)}/5` : null,
          chars ? `${formatNumber(chars)} chars` : null,
          item.learners ? `${item.learners} ${item.learners === 1 ? "learner" : "learners"} · ${formatDuration(item.seconds)}` : null,
        ]
          .filter(Boolean)
          .join(" · ");
        return {
          id: item.id,
          href: titlePath(item),
          title: item.title,
          titleNative: item.titleNative,
          coverUrl: item.coverUrl,
          summaryLine,
          difficulty,
          characterCount: chars,
          learners: item.learners,
          lengthBand,
          tags,
          voiced,
        };
      }),
    };
  }).filter((g) => g.items.length > 0);

  return (
    <div className="mx-auto grid max-w-5xl gap-8">
      <JsonLd
        data={[
          {
            "@context": "https://schema.org",
            "@type": "CollectionPage",
            name: title,
            description,
            url: absoluteUrl("/titles"),
            mainEntity: {
              "@type": "ItemList",
              numberOfItems: Math.min(30, titles.length),
              itemListElement: titles.slice(0, 30).map((t, i) => ({
                "@type": "ListItem",
                position: i + 1,
                name: t.title,
                url: absoluteUrl(titlePath(t)),
              })),
            },
          },
          breadcrumbs([
            { name: "immersionlog", path: "/" },
            { name: "Titles", path: "/titles" },
          ]),
        ]}
      />
      <header>
        <h1 className="font-editorial text-3xl font-medium tracking-tight sm:text-4xl">Japanese titles by difficulty</h1>
        <p className="mt-3 max-w-prose text-sm leading-relaxed text-muted-foreground">
          What learners are reading, watching and playing in Japanese, with Jiten.moe difficulty scores, character counts and
          reading time estimates. Looking for beginner starter picks? Check the{" "}
          <Link href="/guide#find" className="text-primary hover:underline">
            immersion guide media finder
          </Link>{" "}
          or measure your reading pace with the{" "}
          <Link href="/tools/reading-speed" className="text-primary hover:underline">
            Japanese reading speed test
          </Link>
          .
        </p>
      </header>

      <Suspense>
        <TitleCatalogFilter groups={groups} />
      </Suspense>
    </div>
  );
}
