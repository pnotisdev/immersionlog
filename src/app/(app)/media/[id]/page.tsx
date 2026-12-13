import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { canEditItemTotal, isOthersManualItem } from "@/lib/item-access";
import { ExternalLink } from "lucide-react";
import { getDifficultyStats, getMyDifficultyVote } from "@/lib/difficulty-queries";
import { formatDuration, formatNumber } from "@/lib/format";
import { MEDIA_TYPE_META, SOURCE_LABELS, UNIT_LABELS } from "@/lib/media";
import { listMilestonesForEntry } from "@/lib/milestones-queries";
import { getLibraryEntry, getMediaItem, getSessionsForItem } from "@/lib/queries";
import { getMediaCommunity } from "@/lib/social-queries";
import { titlePath } from "@/lib/titles";
import { requireUser } from "@/lib/session";
import { jpdbEnabled } from "@/lib/sources/jpdb";
import type { JitenStats } from "@/lib/sources/types";
import { getActiveTimerView, getLibraryPicks } from "@/lib/view-models";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { AddToLibraryButton } from "@/components/library/add-to-library-button";
import { EntryEditor } from "@/components/library/entry-editor";
import { Milestones } from "@/components/library/milestones";
import { DetailsList } from "@/components/media/details-list";
import { DifficultyVote } from "@/components/media/difficulty-vote";
import { ExternalLinks, safeLinks } from "@/components/media/external-links";
import { JitenCard } from "@/components/media/jiten-card";
import { JpdbLinkControl } from "@/components/media/jpdb-link";
import { isVndbImage, Poster, shouldBypassImageOptimizer } from "@/components/media/poster";
import { TmdbLogo } from "@/components/media/tmdb-logo";
import { Avatar } from "@/components/ranking/avatar";
import { LogSessionButton } from "@/components/sessions/log-session-button";
import { SessionList } from "@/components/sessions/session-list";
import type { SessionView } from "@/components/sessions/types";
import { StatStrip } from "@/components/stats/stat-strip";
import { TimerCard } from "@/components/timer/timer-card";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function generateMetadata(props: PageProps<"/media/[id]">) {
  const { id } = await props.params;
  const item = UUID.test(id) ? await getMediaItem(id) : null;
  return { title: item?.title ?? "Media" };
}

export default async function MediaPage(props: PageProps<"/media/[id]">) {
  const user = await requireUser();
  const tz = user.timezone ?? "UTC";
  const { id } = await props.params;
  if (!UUID.test(id)) notFound();

  const item = await getMediaItem(id);
  if (!item) notFound();

  const [entry, sessions, picks, community, difficulty, myVote, rawTimer] = await Promise.all([
    getLibraryEntry(user.id, id),
    getSessionsForItem(user.id, id),
    getLibraryPicks(user.id),
    getMediaCommunity(id),
    getDifficultyStats(id),
    getMyDifficultyVote(user.id, id),
    getActiveTimerView(user.id),
  ]);
  const timer =
    rawTimer && rawTimer.mediaItemId
      ? {
          ...rawTimer,
          progressUnit: picks.find((p) => p.mediaItemId === rawTimer.mediaItemId)?.progressUnit ?? rawTimer.progressUnit,
        }
      : rawTimer;
  const milestones = entry ? await listMilestonesForEntry(entry.id) : [];

  const totalSeconds = sessions.reduce((a, s) => a + s.durationSeconds, 0);
  const amountByUnit = new Map<string, number>();
  for (const s of sessions) if (s.amount && s.amountUnit) amountByUnit.set(s.amountUnit, (amountByUnit.get(s.amountUnit) ?? 0) + s.amount);

  const sessionViews: SessionView[] = sessions.map((s) => ({
    id: s.id,
    mediaItemId: s.mediaItemId,
    mediaType: s.mediaType,
    label: s.label,
    startedAt: s.startedAt.toISOString(),
    durationSeconds: s.durationSeconds,
    amount: s.amount,
    amountUnit: s.amountUnit,
    notes: s.notes,
    title: item.title,
    coverUrl: item.coverUrl,
  }));

  const meta = MEDIA_TYPE_META[item.type];
  const art = item.bannerUrl ?? item.coverUrl;

  // Written by the URL importers and the Jiten link (src/lib/sources/types.ts ImportMetadata).
  const md = item.metadata ?? {};
  const jitenDetailKeys = ["Character count", "Word count", "Unique kanji", "Jiten difficulty"];
  const details = Object.fromEntries(
    Object.entries(md.details && typeof md.details === "object" ? (md.details as Record<string, string>) : {})
      // The Jiten card below shows these already.
      .filter(([k]) => !(md.jiten && jitenDetailKeys.includes(k))),
  );
  const links = safeLinks(md.links, item.externalUrl);
  const jiten = md.jiten && typeof md.jiten === "object" ? (md.jiten as JitenStats) : null;
  const jitenUrl = safeLinks(md.links).find(([s]) => s === "jiten")?.[1] ?? (item.source === "jiten" ? item.externalUrl : null);
  const jpdbUrl = safeLinks(md.links).find(([s]) => s === "jpdb")?.[1] ?? null;
  const showJpdb = jpdbEnabled();

  return (
    <div className="grid gap-6">
      {/* Key art header: banner when the source has one, otherwise a blurred cover. */}
      <div className="-mx-4 -mt-5 sm:-mt-6">
        <div className="relative h-36 overflow-hidden rounded-b-2xl bg-muted sm:h-56">
          {art && (
            <Image
              src={art}
              alt=""
              fill
              priority
              sizes="100vw"
              unoptimized={shouldBypassImageOptimizer(art)}
              referrerPolicy={isVndbImage(art) ? "no-referrer" : undefined}
              className={item.bannerUrl ? "object-cover" : "scale-110 object-cover blur-xl saturate-150"}
            />
          )}
          {/* Real key art only needs enough scrim to keep the title legible; a blurred
              cover stand-in needs more, or it competes with the page. */}
          <div
            className={
              item.bannerUrl
                ? "absolute inset-0 bg-gradient-to-t from-background via-background/55 via-35% to-transparent"
                : "absolute inset-0 bg-gradient-to-t from-background via-background/75 via-30% to-background/25"
            }
          />
        </div>

        <div className="mx-auto -mt-16 flex max-w-6xl gap-4 px-4 sm:-mt-24 sm:gap-5">
          <div className="w-24 shrink-0 sm:w-36">
            <Poster src={item.coverUrl} title={item.title} type={item.type} sizes="144px" priority />
          </div>
          <div className="min-w-0 flex-1 pt-16 sm:pt-24">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
              <Badge variant="secondary" className="text-[10px]">
                {meta.label}
              </Badge>
              {item.year && <span>{item.year}</span>}
              {item.totalAmount && item.totalUnit && (
                <span>
                  {formatNumber(item.totalAmount)} {UNIT_LABELS[item.totalUnit]}
                </span>
              )}
              {item.source !== "manual" && item.externalUrl && (
                <a
                  href={item.externalUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 hover:text-foreground"
                >
                  {/* TMDB's terms require visible attribution, not just a text mention
                      — see src/components/media/tmdb-logo.tsx. */}
                  {item.source === "tmdb" ? <TmdbLogo className="h-3.5 w-auto" /> : SOURCE_LABELS[item.source]}{" "}
                  <ExternalLink className="size-3" />
                </a>
              )}
              {/* The page to share: it works for people without an account. */}
              {item.source !== "manual" && (
                <Link href={titlePath(item)} className="hover:text-foreground">
                  Public page
                </Link>
              )}
            </div>
            <h1 className="mt-1.5 text-xl font-semibold sm:text-3xl">{item.title}</h1>
            {item.titleNative && (
              <p className="text-sm text-muted-foreground sm:text-base" lang="ja">
                {item.titleNative}
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Once it's in the library, the timer/log card below is the one place to record
          time against it — a second button up here would just be the same action twice. */}
      {!entry && (
        <div className="flex flex-wrap items-center gap-3">
          <AddToLibraryButton mediaItemId={item.id} />
          <LogSessionButton entries={picks} tz={tz} defaultMediaType={item.type} variant="outline" />
        </div>
      )}

      {/* About on the left, Jiten's numbers beside it, so the stats are in view without scrolling. */}
      <div className="grid items-start gap-6 lg:grid-cols-2">
        {(item.description || Object.keys(details).length > 0 || links.length > 0 || showJpdb) && (
          <div className="grid gap-6">
            {item.description && (
              <p className="line-clamp-5 max-w-prose text-sm leading-relaxed text-muted-foreground">{item.description}</p>
            )}

            {(Object.keys(details).length > 0 || links.length > 0 || showJpdb) && (
              <div className="grid max-w-prose gap-3">
                <DetailsList details={details} />
                {(links.length > 0 || showJpdb) && (
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <ExternalLinks links={links} />
                    {showJpdb && !isOthersManualItem(item, user.id) && <JpdbLinkControl mediaItemId={item.id} current={jpdbUrl} />}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        <Card>
          <CardHeader>
            <CardTitle>Jiten.moe</CardTitle>
          </CardHeader>
          <CardContent>
            <JitenCard mediaItemId={item.id} stats={jiten} deckUrl={jitenUrl} defaultQuery={item.titleNative ?? item.title} readOnly={isOthersManualItem(item, user.id)} />
          </CardContent>
        </Card>
      </div>

      {community.learners > 0 && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border bg-surface px-4 py-3">
          <div className="flex -space-x-2">
            {community.recent.slice(0, 6).map((m) => (
              <Link key={m.userId} href={`/u/${m.username}`} title={m.name}>
                <Avatar name={m.name} image={m.image} size="sm" className="ring-2 ring-background" />
              </Link>
            ))}
          </div>
          <p className="text-sm text-muted-foreground">
            <span className="font-medium text-foreground">{community.learners}</span> member
            {community.learners === 1 ? "" : "s"} logged {formatDuration(community.seconds)} here
            {community.avgRating != null && (
              <>
                {" · "}
                <span className="font-medium text-foreground">{community.avgRating.toFixed(1)}</span>/10 average rating
              </>
            )}
          </p>
        </div>
      )}

      <TimerCard timer={timer} entries={picks} tz={tz} fixedItem={entry ? { mediaItemId: item.id, mediaType: item.type } : undefined} />

      <StatStrip
        stats={[
          { label: "Your time", value: formatDuration(totalSeconds), hero: totalSeconds > 0 },
          {
            label: "Sessions",
            value: sessions.length,
            hint: sessions.length ? `${formatDuration(totalSeconds / sessions.length)} average` : undefined,
          },
          ...[...amountByUnit.entries()].slice(0, 2).map(([u, n]) => ({
            label: `${UNIT_LABELS[u as keyof typeof UNIT_LABELS]} logged`,
            value: formatNumber(n),
          })),
        ]}
      />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <Card>
          <CardHeader>
            <CardTitle>{entry ? "In your library" : "Not in your library"}</CardTitle>
          </CardHeader>
          <CardContent>
            {entry ? (
              <EntryEditor
                key={item.id}
                entries={picks}
                tz={tz}
                entry={{
                  mediaItemId: item.id,
                  mediaType: item.type,
                  status: entry.status,
                  progress: entry.progress,
                  progressUnit: entry.progressUnit,
                  rating: entry.rating,
                  notes: entry.notes,
                  startedAt: entry.startedAt,
                  finishedAt: entry.finishedAt,
                  totalAmount: item.totalAmount,
                  totalUnit: item.totalUnit,
                  // API-sourced lengths are authoritative; only fill in when the source had none.
                  canEditTotal: canEditItemTotal(item, user.id),
                }}
              />
            ) : (
              <p className="text-sm text-muted-foreground">Add it to track status and progress.</p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Your sessions</CardTitle>
          </CardHeader>
          <CardContent>
            <SessionList sessions={sessionViews} entries={picks} tz={tz} emptyText="No time logged on this yet." />
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <Card>
          <CardHeader>
            <CardTitle>Difficulty</CardTitle>
          </CardHeader>
          <CardContent>
            <DifficultyVote mediaItemId={item.id} initialAverage={difficulty.average} initialCount={difficulty.count} initialVote={myVote} />
            {/* Jiten's own estimate, labelled as such and kept apart from the community vote. */}
            {jiten?.difficulty != null && (
              <p className="mt-3 text-xs text-muted-foreground">
                Jiten.moe estimate: <span className="font-medium text-foreground tabular-nums">{jiten.difficulty.toFixed(2)} / 5</span>
              </p>
            )}
          </CardContent>
        </Card>

        {entry && (
          <Card>
            <CardHeader>
              <CardTitle>Milestones</CardTitle>
            </CardHeader>
            <CardContent>
              <Milestones libraryEntryId={entry.id} mediaItemId={item.id} items={milestones} />
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}
