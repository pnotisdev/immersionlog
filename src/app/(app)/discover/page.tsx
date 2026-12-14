import Link from "next/link";
import { Suspense } from "react";
import { ChevronRight } from "lucide-react";
import { coverTint } from "@/lib/cover-tint";
import { presetRange } from "@/lib/dates";
import { getDifficultyForItems } from "@/lib/difficulty-queries";
import { formatDuration } from "@/lib/format";
import {
  challengePicks,
  difficultyForVndb,
  getLearnerProfile,
  getUserOwnedMediaKeys,
  goodFirstAnime,
  type LearnerPick,
  type OwnedMediaKeys,
  recentlyFinishedByCommunity,
  shortReads,
  similarDifficulty,
} from "@/lib/learner-picks";
import { getCommunityTopItems } from "@/lib/queries";
import { requireUser } from "@/lib/session";
import { getShelf, type ShelfKey } from "@/lib/sources/browse";
import { DiscoverSearch } from "@/components/discover/discover-search";
import { DiscoverTile } from "@/components/discover/discover-tile";
import { Spotlight } from "@/components/discover/spotlight";
import { MediaRail } from "@/components/media/media-rail";
import { Rail } from "@/components/media/scroll-rail";
import { Skeleton } from "@/components/ui/skeleton";

export const metadata = { title: "Discover" };

/** The browse-by-source shelves, after the learner ones. */
const SOURCE_SHELVES = ["anime", "manga", "light_novel", "visual_novel"] as const satisfies readonly ShelfKey[];

const difficultyMeta = (d: number | null) => (d != null ? `Difficulty ${d.toFixed(1)}/5` : undefined);

export default async function DiscoverPage() {
  const user = await requireUser();
  const tz = user.timezone ?? "UTC";
  const month = presetRange("month", tz, new Date());
  const [community, owned] = await Promise.all([
    getCommunityTopItems(month.from, month.to, 16),
    getUserOwnedMediaKeys(user.id),
  ]);
  const difficulty = await getDifficultyForItems(community.map((c) => c.mediaItemId));

  return (
    <div className="grid gap-9">
      <DiscoverSearch />

      <Suspense fallback={<ShelfSkeleton />}>
        <LearnerShelves userId={user.id} owned={owned} />
      </Suspense>

      <Suspense fallback={<ShelfSkeleton />}>
        <ExternalShelf shelfKey="voiced_vn" owned={owned} />
      </Suspense>

      {community.length > 0 && (
        <MediaRail
          title="Popular with members this month"
          items={community.map((c) => {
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
        <CommunityFinished owned={owned} />
      </Suspense>

      {SOURCE_SHELVES.map((key) => (
        <Suspense key={key} fallback={<ShelfSkeleton />}>
          <ExternalShelf shelfKey={key} owned={owned} />
        </Suspense>
      ))}
    </div>
  );
}

/** Shelves picked from the Jiten mirror: two for this learner (when their library allows), two for anyone. */
async function LearnerShelves({ userId, owned }: { userId: string; owned: OwnedMediaKeys }) {
  const profile = await getLearnerProfile(userId);
  const shelves = await Promise.all([
    profile.anchor ? similarDifficulty(profile.anchor.row, profile.owned) : Promise.resolve([]),
    challengePicks(profile),
    goodFirstAnime(profile.owned),
    shortReads(profile.owned),
  ]);
  // A title shows once on the page, in the first shelf that has it.
  const shown = new Set<number>();
  const [similar, challenge, firstAnime, short] = shelves.map((picks) =>
    picks.filter((p) => {
      if (shown.has(p.deckId)) return false;
      shown.add(p.deckId);
      return true;
    }),
  );

  // The page opens on the most personal shelf there is, its first pick shown at full size.
  const lead = [profile.anchor ? similar : [], profile.level != null ? challenge : [], firstAnime].find((picks) => picks.length >= 4);
  const spotlight = lead ? { pick: lead[0], tint: await coverTint(lead[0].result.coverUrl) } : null;
  const spot = (picks: LearnerPick[]) => (spotlight && picks === lead ? spotlight : undefined);

  return (
    <>
      {profile.anchor && (
        <PickRail
          title={`Similar difficulty to ${profile.anchor.title}`}
          description="Based on titles you've already completed."
          picks={similar}
          spotlight={spot(similar)}
          owned={owned}
          meta={(p) => difficultyMeta(p.difficulty)}
        />
      )}
      {profile.level != null && (
        <PickRail
          title="Challenge yourself"
          description={`Titles slightly above your current estimated level (Jiten ${profile.level.toFixed(1)}, from ${profile.levelBasis} titles).`}
          picks={challenge}
          spotlight={spot(challenge)}
          owned={owned}
          meta={(p) => difficultyMeta(p.difficulty)}
        />
      )}
      <PickRail
        title="Good first anime for immersion"
        description="Everyday language, relatively straightforward dialogue and approachable speech."
        picks={firstAnime}
        spotlight={spot(firstAnime)}
        owned={owned}
        meta={(p) => difficultyMeta(p.difficulty)}
      />
      <PickRail
        title="Short reads under 50,000 characters"
        picks={short}
        owned={owned}
        meta={(p) =>
          [p.characterCount != null ? `${Math.round(p.characterCount / 1000)}k chars` : null, p.difficulty != null ? `${p.difficulty.toFixed(1)}/5` : null]
            .filter(Boolean)
            .join(" · ") || undefined
        }
      />
    </>
  );
}

function PickRail({
  title,
  description,
  picks,
  spotlight,
  owned,
  meta,
}: {
  title: string;
  description?: string;
  picks: LearnerPick[];
  /** The shelf's first pick, shown at full size above the rest. */
  spotlight?: { pick: LearnerPick; tint: string | null };
  owned: OwnedMediaKeys;
  meta: (p: LearnerPick) => string | undefined;
}) {
  const rest = spotlight ? picks.filter((p) => p.deckId !== spotlight.pick.deckId) : picks;
  // A shelf of one or two reads as a mistake, not a recommendation.
  if (rest.length < 3) return null;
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
        <DiscoverTile key={p.deckId} item={p.result} meta={meta(p)} inLibrary={has(p)} sizes="152px" className="w-[152px] shrink-0" />
      ))}
    </Rail>
  );
}

async function CommunityFinished({ owned }: { owned: OwnedMediaKeys }) {
  const items = await recentlyFinishedByCommunity();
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

async function ExternalShelf({ shelfKey, owned }: { shelfKey: ShelfKey; owned: OwnedMediaKeys }) {
  const shelf = await getShelf(shelfKey);
  if (shelf.items.length === 0) return null;
  // VNDB titles that Jiten has parsed get its difficulty in place of the type/year line.
  const vnDifficulty = shelfKey === "voiced_vn" ? await difficultyForVndb(shelf.items.map((i) => i.sourceId)) : null;
  return (
    <Rail
      title={shelf.title}
      action={
        <Link
          href={`/discover/${shelf.key}`}
          className="inline-flex items-center gap-0.5 text-xs text-muted-foreground transition-colors hover:text-foreground"
        >
          View all <ChevronRight className="size-3.5" />
        </Link>
      }
    >
      {shelf.items.map((item) => (
        <DiscoverTile
          key={`${item.source}:${item.sourceId}`}
          item={item}
          meta={difficultyMeta(vnDifficulty?.get(item.sourceId) ?? null)}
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
