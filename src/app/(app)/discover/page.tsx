import Link from "next/link";
import { Suspense } from "react";
import { ChevronRight } from "lucide-react";
import { publicCover } from "@/lib/adult-cover";
import { coverTint } from "@/lib/cover-tint";
import { presetRange } from "@/lib/dates";
import { getDifficultyForItems } from "@/lib/difficulty-queries";
import { searchCatalog } from "@/lib/discover-catalog";
import { type CatalogFilters, type CatalogMedium, discoverHref } from "@/lib/discover-filters";
import { getSavedFilters } from "@/lib/discover-queries";
import { withBadges } from "@/lib/external-badges";
import { formatDuration } from "@/lib/format";
import {
  challengePicks,
  getCatalogViewer,
  getUserOwnedMediaKeys,
  goodFirstAnime,
  type LearnerPick,
  nextInSeries,
  type OwnedMediaKeys,
  recentlyFinishedByCommunity,
  shortReads,
  tastePicks,
} from "@/lib/learner-picks";
import { exploreLists } from "@/lib/list-queries";
import { allowsAdult } from "@/lib/nsfw";
import { getCommunityTopItems } from "@/lib/queries";
import { getYouTubeLearnerPicks } from "@/lib/youtube-discovery";
import { requireUser } from "@/lib/session";
import { animeSeasonOf } from "@/lib/sources/anilist";
import { getSeasonAnime, getShelf, type ShelfKey } from "@/lib/sources/browse";
import type { SearchResult } from "@/lib/sources/types";
import { extractTitleTags } from "@/lib/titles-filters";
import { DiscoverNav } from "@/components/discover/discover-nav";
import { DiscoverSearch } from "@/components/discover/discover-search";
import { DiscoverTile } from "@/components/discover/discover-tile";
import { SavedFilters } from "@/components/discover/saved-filters";
import { Spotlight } from "@/components/discover/spotlight";
import { ListCard } from "@/components/lists/list-card";
import { MediaRail } from "@/components/media/media-rail";
import { Rail } from "@/components/media/scroll-rail";
import { Skeleton } from "@/components/ui/skeleton";

export const metadata = { title: "Discover" };

/** The browse-by-source shelves, after the learner ones. */
const SOURCE_SHELVES = ["anime", "manga", "light_novel", "visual_novel"] as const satisfies readonly ShelfKey[];

type Viewer = Awaited<ReturnType<typeof getCatalogViewer>>;

interface ShelfProps {
  viewer: Viewer;
  owned: OwnedMediaKeys;
  /** "Hide titles in my library", from the URL. */
  hideOwned: boolean;
}

export default async function DiscoverPage(props: PageProps<"/discover">) {
  const user = await requireUser();
  const hideOwned = (await props.searchParams).hideOwned === "1";
  const tz = user.timezone ?? "UTC";
  const month = presetRange("month", tz, new Date());
  const [viewer, community, owned, saved] = await Promise.all([
    getCatalogViewer(user),
    getCommunityTopItems(month.from, month.to, 24),
    getUserOwnedMediaKeys(user.id),
    getSavedFilters(user.id),
  ]);
  const allowAdult = allowsAdult(viewer.mode);
  const popular = community.filter((c) => (allowAdult || !c.adult) && !(hideOwned && owned.mediaItemIds.has(c.mediaItemId))).slice(0, 16);
  const difficulty = await getDifficultyForItems(popular.map((c) => c.mediaItemId));
  const shelf = { viewer, owned, hideOwned };

  return (
    <div className="grid gap-9">
      <div className="grid gap-5">
        <DiscoverSearch />
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <div className="w-full min-w-0 lg:w-auto lg:flex-1">
            <DiscoverNav active="/discover" />
          </div>
          <div className="flex items-center gap-3 text-xs text-muted-foreground">
            {allowAdult && (
              <Link href="/settings#adult-content" className="rounded-sm border border-border px-2 py-1 hover:text-foreground" title="Change this in Settings">
                18+ titles on
              </Link>
            )}
            <Link href={hideOwned ? "/discover" : "/discover?hideOwned=1"} scroll={false} role="switch" aria-checked={hideOwned} className="hover:text-foreground">
              {hideOwned ? "Show titles in my library" : "Hide titles in my library"}
            </Link>
          </div>
        </div>
        <SavedFilters filters={saved} />
      </div>

      <Suspense fallback={<ShelfSkeleton />}>
        <LearnerShelves {...shelf} />
      </Suspense>

      <Suspense fallback={<ShelfSkeleton />}>
        <SeasonShelf {...shelf} />
      </Suspense>

      <Suspense fallback={<ShelfSkeleton />}>
        <CatalogShelves {...shelf} />
      </Suspense>

      <Suspense fallback={null}>
        <ListsShelf userId={user.id} viewer={viewer} />
      </Suspense>

      <Suspense fallback={<ShelfSkeleton />}>
        <YouTubeShelf owned={owned} hideOwned={hideOwned} />
      </Suspense>

      {popular.length > 0 && (
        <MediaRail
          title="Popular with members this month"
          items={popular.map((c) => {
            const d = difficulty.get(c.mediaItemId);
            return {
              mediaItemId: c.mediaItemId,
              slug: c.slug,
              title: c.title,
              coverUrl: c.coverUrl,
              type: c.type,
              inLibrary: owned.mediaItemIds.has(c.mediaItemId),
              meta: `${formatDuration(c.seconds)} · ${c.learners} learner${c.learners === 1 ? "" : "s"}${d?.average != null ? ` · Difficulty ${d.average.toFixed(1)}/5` : ""}`,
            };
          })}
        />
      )}

      <Suspense fallback={null}>
        <CommunityFinished owned={owned} hideOwned={hideOwned} />
      </Suspense>

      {SOURCE_SHELVES.map((key) => (
        <Suspense key={key} fallback={<ShelfSkeleton />}>
          <ExternalShelf shelfKey={key} {...shelf} />
        </Suspense>
      ))}
    </div>
  );
}

/** Shelves picked from the Jiten mirror for this learner, as far as their library allows, then for any beginner. */
async function LearnerShelves({ viewer, owned }: ShelfProps) {
  const { profile } = viewer;
  const opts = { mode: viewer.mode, mutedTags: viewer.mutedTags };
  const shelves = await Promise.all([
    nextInSeries(profile, undefined, opts),
    tastePicks(profile, undefined, opts),
    challengePicks(profile, undefined, opts),
    goodFirstAnime(new Set([...profile.owned, ...profile.dismissed]), undefined, opts),
  ]);
  // A title shows once on the page, in the first shelf that has it.
  const shown = new Set<number>();
  const unique = <T extends LearnerPick>(picks: T[]) =>
    picks.filter((p) => {
      if (shown.has(p.deckId) || profile.dismissedKeys.has(`${p.result.source}:${p.result.sourceId}`)) return false;
      shown.add(p.deckId);
      return true;
    });
  const next = unique(shelves[0]);
  const taste = unique(shelves[1]);
  const challenge = unique(shelves[2]);
  const firstAnime = unique(shelves[3]);

  // The page opens on the most personal shelf there is, its first pick shown at full size.
  const lead = [taste, profile.level != null ? challenge : [], firstAnime].find((picks) => picks.length >= 4);
  const spotlight = lead ? { pick: lead[0], tint: await coverTint(publicCover(lead[0].result.coverUrl)) } : null;
  const spot = (picks: LearnerPick[]) => (spotlight && picks === lead ? spotlight : undefined);
  const because = new Map(taste.map((p) => [p.deckId, p.because]));
  const liked = [...new Set(profile.anchors.map((a) => a.title))].slice(0, 3);

  return (
    <>
      <PickRail title="Next in series" description="Sequels to titles you finished." picks={next} owned={owned} min={1} />
      <PickRail
        title={liked.length ? `Because you liked ${new Intl.ListFormat("en").format(liked)}` : "Because of what you liked"}
        description="Near your level, sharing the most with your top-rated and latest finished titles."
        picks={taste}
        spotlight={spot(taste)}
        owned={owned}
        meta={(p) => (because.has(p.deckId) ? `Like ${because.get(p.deckId)}` : undefined)}
      />
      {profile.level != null && (
        <PickRail
          title="Challenge yourself"
          description={`Titles slightly above your current estimated level (Jiten ${profile.level.toFixed(1)}, from ${profile.levelBasis} titles).`}
          picks={challenge}
          spotlight={spot(challenge)}
          owned={owned}
        />
      )}
      <PickRail
        title="Good first anime for immersion"
        description="Everyday language, relatively straightforward dialogue and approachable speech."
        picks={firstAnime}
        spotlight={spot(firstAnime)}
        owned={owned}
      />
    </>
  );
}

/** Shelves that are one saved search of the explorers: "View all" opens exactly that search. */
const CATALOG_SHELVES: { title: string; description: string; medium: CatalogMedium; filters: Partial<CatalogFilters> }[] = [
  {
    title: "Starter manga",
    description: "First volumes of well-rated series with a Jiten difficulty of 2.2 or less.",
    medium: "manga",
    filters: { maxDiff: 2.2, sort: "rating" },
  },
  {
    title: "Slow and clear anime for listening",
    description: "Under 300 mora a minute, at an approachable difficulty.",
    medium: "anime",
    filters: { maxSpeechSpeed: 300, maxDiff: 2.5, sort: "rating" },
  },
  {
    title: "Short voiced visual novels",
    description: "Under 150,000 characters, with at least part of the text read aloud.",
    medium: "visual_novel",
    filters: { length: "short", voiced: "partial", sort: "popular" },
  },
];

async function CatalogShelves({ viewer, owned }: ShelfProps) {
  const { profile } = viewer;
  // These always leave out what's in the library or was dismissed: they're suggestions.
  const suggesting = { ...viewer, excludedDecks: profile.dismissed, excludedKeys: profile.dismissedKeys };
  const nsfw = allowsAdult(viewer.mode) ? ("all" as const) : ("safe" as const);
  const [short, ...pages] = await Promise.all([
    shortReads(new Set([...profile.owned, ...profile.dismissed]), undefined, { mode: viewer.mode, mutedTags: viewer.mutedTags }),
    ...CATALOG_SHELVES.map((s) => searchCatalog(s.medium, { ...s.filters, nsfw, hideOwned: true }, suggesting, { pageSize: 20, withTotal: false })),
  ]);
  const rails = CATALOG_SHELVES.map((s, i) =>
    pages[i].items.length < 3 ? null : (
      <Rail key={s.title} title={s.title} description={s.description} action={<ViewAll href={discoverHref(s.medium, { ...s.filters, nsfw })} />}>
        {pages[i].items.map((item) => (
          <DiscoverTile key={item.key} item={item.result} dismissible className="w-[132px] shrink-0" />
        ))}
      </Rail>
    ),
  );
  return (
    <>
      {rails[0]}
      <PickRail
        title="Short reads under 50,000 characters"
        description="Manga, novels and visual novels you could finish in a weekend."
        picks={short}
        owned={owned}
        meta={(p) => (p.characterCount != null ? `${Math.round(p.characterCount / 1000)}k chars` : undefined)}
      />
      {rails.slice(1)}
    </>
  );
}

async function SeasonShelf({ viewer, owned, hideOwned }: ShelfProps) {
  const { season, year } = animeSeasonOf(new Date());
  const items = await withBadges(visible(await getSeasonAnime(season, year), viewer, owned, hideOwned));
  if (items.length < 3) return null;
  // Titles Jiten already has numbers for come first.
  const scored = items.filter((i) => i.badges?.difficulty != null);
  return (
    <Rail
      title={`${season.charAt(0)}${season.slice(1).toLowerCase()} ${year} anime`}
      description="Airing this season, with Jiten difficulty and speech speed where episodes have been parsed."
      action={<ViewAll href={discoverHref("anime", { season: `${year}-${season}`, includeSequels: true })} />}
    >
      {[...scored, ...items.filter((i) => !scored.includes(i))].map((item) => (
        <DiscoverTile key={item.sourceId} item={item} inLibrary={owned.sourceKeys.has(`${item.source}:${item.sourceId}`)} className="w-[132px] shrink-0" />
      ))}
    </Rail>
  );
}

async function ListsShelf({ userId, viewer }: { userId: string; viewer: Viewer }) {
  const { lists } = await exploreLists({ id: userId, mode: viewer.mode }, { limit: 12, minItems: 3 });
  if (!lists.length) return null;
  return (
    <Rail title="Community lists" action={<ViewAll href="/lists" />}>
      {lists.map((l) => (
        <ListCard key={l.id} list={l} className="w-72 shrink-0" />
      ))}
    </Rail>
  );
}

/** What a shelf from another site may show this member: their muted tags and library setting apply there too. */
function visible(items: SearchResult[], viewer: Viewer, owned: OwnedMediaKeys, hideOwned: boolean): SearchResult[] {
  const muted = new Set((viewer.mutedTags ?? []).map((t) => t.toLowerCase()));
  return items.filter(
    (i) =>
      !(hideOwned && owned.sourceKeys.has(`${i.source}:${i.sourceId}`)) &&
      !(muted.size && extractTitleTags(i.metadata ?? null).some((t) => muted.has(t.toLowerCase()))),
  );
}

function ViewAll({ href, children = "View all" }: { href: string; children?: string }) {
  return (
    <Link href={href} className="inline-flex items-center gap-0.5 text-xs text-muted-foreground transition-colors hover:text-foreground">
      {children} <ChevronRight className="size-3.5" />
    </Link>
  );
}

function PickRail({
  title,
  description,
  picks,
  spotlight,
  owned,
  meta,
  min = 3,
}: {
  title: string;
  description?: string;
  picks: LearnerPick[];
  /** The shelf's first pick, shown at full size above the rest. */
  spotlight?: { pick: LearnerPick; tint: string | null };
  owned: OwnedMediaKeys;
  meta?: (p: LearnerPick) => string | undefined;
  min?: number;
}) {
  const rest = spotlight ? picks.filter((p) => p.deckId !== spotlight.pick.deckId) : picks;
  // A shelf of one or two reads as a mistake, not a recommendation.
  if (rest.length < min) return null;
  const has = (p: LearnerPick) =>
    owned.sourceKeys.has(`${p.result.source}:${p.result.sourceId}`) || owned.sourceKeys.has(`jiten:${p.deckId}`);
  return (
    <Rail
      title={title}
      description={description}
      lead={
        spotlight && (
          <Spotlight
            item={spotlight.pick.result}
            difficulty={spotlight.pick.difficulty}
            characterCount={spotlight.pick.characterCount}
            speechSpeed={spotlight.pick.speechSpeed}
            tint={spotlight.tint}
            inLibrary={has(spotlight.pick)}
          />
        )
      }
    >
      {/* Larger than the browse-by-source shelves below: these were picked for this learner. */}
      {rest.map((p) => (
        <DiscoverTile key={p.deckId} item={p.result} meta={meta?.(p)} inLibrary={has(p)} dismissible sizes="152px" className="w-[152px] shrink-0" />
      ))}
    </Rail>
  );
}

async function YouTubeShelf({ owned, hideOwned }: { owned: OwnedMediaKeys; hideOwned: boolean }) {
  const all = await getYouTubeLearnerPicks(undefined, undefined, 16);
  const picks = hideOwned
    ? all.filter((p) => !owned.sourceKeys.has(`${p.result.source}:${p.result.sourceId}`) && !owned.sourceKeys.has(`jiten:${p.deckId}`))
    : all;
  if (picks.length < 3) return null;
  return (
    <Rail
      title="Japanese YouTubers by difficulty"
      description="Channels scored for linguistic difficulty and spoken speed (mora/min)."
      action={
        <ViewAll href="/discover/youtube">View all YouTubers</ViewAll>
      }
    >
      {picks.map((p) => (
        <DiscoverTile
          key={p.deckId}
          item={p.result}
          meta={[
            p.difficulty != null ? `Difficulty ${p.difficulty.toFixed(1)}/5` : null,
            p.speechSpeed != null ? `${Math.round(p.speechSpeed)} mora/min` : null,
          ]
            .filter(Boolean)
            .join(" · ") || undefined}
          inLibrary={
            owned.sourceKeys.has(`${p.result.source}:${p.result.sourceId}`) || owned.sourceKeys.has(`jiten:${p.deckId}`)
          }
          className="w-[132px] shrink-0"
        />
      ))}
    </Rail>
  );
}

async function CommunityFinished({ owned, hideOwned }: { owned: OwnedMediaKeys; hideOwned: boolean }) {
  const items = (await recentlyFinishedByCommunity()).filter((i) => !(hideOwned && owned.mediaItemIds.has(i.mediaItemId)));
  if (items.length < 3) return null;
  return (
    <MediaRail
      title="Recently completed by the community"
      items={items.map((i) => ({
        mediaItemId: i.mediaItemId,
        slug: i.slug,
        title: i.title,
        coverUrl: i.coverUrl,
        type: i.type,
        inLibrary: owned.mediaItemIds.has(i.mediaItemId),
        meta: `Finished by ${i.by}`,
      }))}
    />
  );
}

async function ExternalShelf({ shelfKey, viewer, owned, hideOwned }: ShelfProps & { shelfKey: (typeof SOURCE_SHELVES)[number] }) {
  const shelf = await getShelf(shelfKey);
  const items = await withBadges(visible(shelf.items, viewer, owned, hideOwned));
  if (items.length === 0) return null;
  return (
    <Rail title={shelf.title} action={<ViewAll href={discoverHref(shelfKey, { sort: "popular" })} />}>
      {items.map((item) => (
        <DiscoverTile
          key={`${item.source}:${item.sourceId}`}
          item={item}
          inLibrary={owned.sourceKeys.has(`${item.source}:${item.sourceId}`)}
          className="w-[132px] shrink-0"
        />
      ))}
    </Rail>
  );
}

function ShelfSkeleton() {
  return (
    <section>
      <Skeleton className="mb-3 h-3 w-32" />
      <div className="-mx-4 flex gap-5 overflow-hidden px-4 sm:mx-0 sm:px-0">
        {Array.from({ length: 8 }).map((_, i) => (
          <div key={i} className="w-[132px] shrink-0">
            <Skeleton className="aspect-[2/3] w-full rounded-md" />
            <Skeleton className="mt-2 h-3 w-full" />
          </div>
        ))}
      </div>
    </section>
  );
}
