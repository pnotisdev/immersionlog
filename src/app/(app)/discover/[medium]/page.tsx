import Link from "next/link";
import { notFound } from "next/navigation";
import { getT } from "@/lib/i18n/server";
import type { Translate } from "@/lib/i18n";
import { type CatalogItem, searchCatalog } from "@/lib/discover-catalog";
import { type CatalogFilters, type CatalogMedium, discoverHref, isCatalogMedium, MEDIUM_LABELS, parseFilters } from "@/lib/discover-filters";
import { getCatalogViewer } from "@/lib/learner-picks";
import { allowsAdult } from "@/lib/nsfw";
import { requireUser } from "@/lib/session";
import { ANIME_SEASONS, animeSeasonOf } from "@/lib/sources/anilist";
import { CompareProvider } from "@/components/discover/compare-tray";
import { DiscoverNav } from "@/components/discover/discover-nav";
import { DiscoverTile } from "@/components/discover/discover-tile";
import { FilterBar } from "@/components/discover/filter-bar";
import { EmptyState } from "@/components/layout/empty-state";
import { PageHeader } from "@/components/layout/page-header";

export async function generateMetadata(props: PageProps<"/discover/[medium]">) {
  const t = await getT();
  const { medium } = await props.params;
  return { title: isCatalogMedium(medium) ? t("{medium} · Discover", { medium: t(MEDIUM_LABELS[medium]) }) : t("Discover") };
}

/** The last eight broadcast seasons, newest first. */
function recentSeasons(now: Date, t: Translate): [string, string][] {
  const { season, year } = animeSeasonOf(now);
  const at = year * 4 + ANIME_SEASONS.indexOf(season);
  return Array.from({ length: 8 }, (_, i) => {
    const s = ANIME_SEASONS[(at - i) % 4];
    const y = Math.floor((at - i) / 4);
    return [`${y}-${s}`, t(`season::${s.charAt(0)}${s.slice(1).toLowerCase()} {year}`, { year: String(y) })];
  });
}

function tileMeta(medium: CatalogMedium, i: CatalogItem, t: Translate): string | undefined {
  const parts = [
    medium === "anime" && i.speechSpeed ? t("{n} mora/min", { n: Math.round(i.speechSpeed) }) : null,
    medium !== "anime" && i.characterCount ? t("{count} chars", { count: t.compact(i.characterCount) }) : null,
    medium === "visual_novel" && !i.characterCount && i.vnLengthMinutes ? t("~{n} h", { n: Math.max(1, Math.round(i.vnLengthMinutes / 60)) }) : null,
    i.result.year,
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : undefined;
}

export default async function MediumPage(props: PageProps<"/discover/[medium]">) {
  const t = await getT();
  const user = await requireUser();
  const { medium } = await props.params;
  if (!isCatalogMedium(medium)) notFound();

  const viewer = await getCatalogViewer(user);
  const allowAdult = allowsAdult(viewer.mode);
  const defaultNsfw = allowAdult ? ("all" as const) : ("safe" as const);
  const parsed = parseFilters(medium, await props.searchParams, { defaultNsfw });
  const filters: CatalogFilters = {
    ...parsed,
    nsfw: allowAdult ? parsed.nsfw : "safe",
    aroundLevel: parsed.aroundLevel && viewer.level != null,
  };
  const { items, total, page, pages } = t.titles(await searchCatalog(medium, filters, viewer));

  return (
    <div>
      <PageHeader title={t(MEDIUM_LABELS[medium])} description={t("{n} title|{n} titles", { n: total })} />
      <DiscoverNav active={`/discover/${medium}`} className="mb-5" />
      <FilterBar
        key={medium}
        medium={medium}
        filters={filters}
        level={viewer.level ?? null}
        allowAdult={allowAdult}
        mutedCount={viewer.mutedTags?.length ?? 0}
        seasons={medium === "anime" ? recentSeasons(new Date(), t) : []}
      />

      <CompareProvider key={`compare:${medium}`} medium={medium}>
        {items.length === 0 ? (
          <EmptyState title={t("Nothing matches all of those filters. Try removing one.")} />
        ) : (
          <div className="mt-6 grid grid-cols-3 gap-x-3 gap-y-5 sm:grid-cols-4 lg:grid-cols-6">
            {items.map((i) => (
              <DiscoverTile
                key={i.key}
                item={i.result}
                meta={tileMeta(medium, i, t)}
                compareKey={i.key}
                inLibrary={(i.deckId != null && viewer.profile.owned.has(i.deckId)) || viewer.profile.ownedKeys.has(`${i.result.source}:${i.result.sourceId}`)}
                className="w-full"
                sizes="(max-width: 640px) 33vw, 190px"
              />
            ))}
          </div>
        )}
      </CompareProvider>

      {pages > 1 && (
        <nav aria-label={t("Pages")} className="mt-8 flex items-center justify-center gap-4 text-sm">
          {page > 1 && (
            <Link href={discoverHref(medium, { ...filters, page: page - 1 }, { defaultNsfw })} rel="prev" className="text-primary hover:underline">
              {t("Previous")}
            </Link>
          )}
          <span className="text-muted-foreground tabular-nums">
            {t("Page {page} of {pages}", { page, pages })}
          </span>
          {page < pages && (
            <Link href={discoverHref(medium, { ...filters, page: page + 1 }, { defaultNsfw })} rel="next" className="text-primary hover:underline">
              {t("Next")}
            </Link>
          )}
        </nav>
      )}
    </div>
  );
}
