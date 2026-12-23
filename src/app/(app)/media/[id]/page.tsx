import { VideoProgress } from "@/components/reports/video-progress";
import { EpisodeLog } from "@/components/reports/episode-log";
import type { CSSProperties } from "react";
import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import { getT } from "@/lib/i18n/server";
import { rich } from "@/lib/i18n/rich";
import { canEditItemTotal, isOthersManualItem } from "@/lib/item-access";
import { ExternalLink, ListPlus } from "lucide-react";
import { coverTint } from "@/lib/cover-tint";
import { getComparisonCandidates, getDifficultyContext, getDifficultyStats, getMyDifficultyVote } from "@/lib/difficulty-queries";
import { formatNumber } from "@/lib/format";
import { getKanjiProgress } from "@/lib/kanji-queries";
import { getLearnerProfile, getTitleComparison, type LearnerPick } from "@/lib/learner-picks";
import { listsWithTitle } from "@/lib/list-queries";
import { allowsAdult, mutedTagsOf, nsfwModeOf } from "@/lib/nsfw";
import { buildVnView, kanjiFit } from "@/lib/vn-view";
import { getVnForItem } from "@/lib/vndb-catalog";
import { isAdultCover } from "@/lib/adult-cover";
import { getLinguisticProfile } from "@/lib/linguistic-difficulty";
import { MEDIA_TYPE_META, SOURCE_LABELS, UNIT_LABELS } from "@/lib/media";
import { listMilestonesForEntry } from "@/lib/milestones-queries";
import { dayKey } from "@/lib/dates";
import { finishEstimate } from "@/lib/finish-estimate";
import { getReadingMetrics } from "@/lib/progression-queries";
import { getLibraryEntry, getSessionsForItem, resolveMediaItem } from "@/lib/queries";
import { getMediaReviews } from "@/lib/review-queries";
import { getMediaCommunity } from "@/lib/social-queries";
import { isAdult, mediaPath, titlePath } from "@/lib/titles";
import { getSiteUrl } from "@/lib/site";
import { requireUser } from "@/lib/session";
import { jpdbEnabled } from "@/lib/sources/jpdb";
import type { JitenStats, TranscriptAnalysis } from "@/lib/sources/types";
import { getActiveTimerView, getLibraryPicks } from "@/lib/view-models";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { DiscoverTile } from "@/components/discover/discover-tile";
import { AddToList } from "@/components/lists/add-to-list";
import { ListCard } from "@/components/lists/list-card";
import { Rail } from "@/components/media/scroll-rail";
import { SteppingStones } from "@/components/media/stepping-stones";
import { VnRelations, VnScreenshots, VnSpecs, VnTags } from "@/components/media/vn-panels";
import { Button } from "@/components/ui/button";
import { AddToLibraryButton } from "@/components/library/add-to-library-button";
import { EntryEditor } from "@/components/library/entry-editor";
import { Milestones } from "@/components/library/milestones";
import { DetailsList } from "@/components/media/details-list";
import { DifficultyCompare } from "@/components/media/difficulty-compare";
import { DifficultyVote } from "@/components/media/difficulty-vote";
import { ExternalLinks, safeLinks } from "@/components/media/external-links";
import { JitenCard } from "@/components/media/jiten-card";
import { JpdbLinkControl } from "@/components/media/jpdb-link";
import { LinguisticProfile } from "@/components/media/linguistic-profile";
import { MediaReviews } from "@/components/media/media-reviews";
import { TitleHeader } from "@/components/media/title-header";
import { TmdbLogo } from "@/components/media/tmdb-logo";
import { TranscriptAnalysisCard, type KanjiCoverageSummary } from "@/components/media/transcript-analysis-card";
import { Panel } from "@/components/layout/panel";
import { Avatar } from "@/components/ranking/avatar";
import { LogSessionButton } from "@/components/sessions/log-session-button";
import { SessionList } from "@/components/sessions/session-list";
import type { SessionView } from "@/components/sessions/types";
import { StatStrip } from "@/components/stats/stat-strip";
import { TimerCard } from "@/components/timer/timer-card";

export async function generateMetadata(props: PageProps<"/media/[id]">) {
  const { id } = await props.params;
  const t = await getT();
  const item = t.titles(await resolveMediaItem(id));
  return { title: item?.title ?? t("Media") };
}

export default async function MediaPage(props: PageProps<"/media/[id]">) {
  const t = await getT();
  const user = await requireUser();
  const tz = user.timezone ?? "UTC";
  const { id: rawParam } = await props.params;

  const item = t.titles(await resolveMediaItem(rawParam));
  if (!item) notFound();

  const decodedParam = (() => {
    try {
      return decodeURIComponent(rawParam);
    } catch {
      return rawParam;
    }
  })();
  if (item.slug && decodedParam !== item.slug) {
    permanentRedirect(mediaPath(item));
  }
  const id = item.id;

  const md = item.metadata ?? {};
  const jiten = md.jiten && typeof md.jiten === "object" ? (md.jiten as JitenStats) : null;
  const transcriptAnalysis =
    md.transcriptAnalysis && typeof md.transcriptAnalysis === "object"
      ? (md.transcriptAnalysis as TranscriptAnalysis)
      : null;

  const mode = nsfwModeOf(user);
  const adult = isAdult(item);
  // An 18+ title only lends its cover to the page's art when the cover is safe and the member lists such titles.
  const noArt = isAdultCover(item.coverUrl) || (adult && !allowsAdult(mode));
  const [
    entry,
    sessions,
    picks,
    community,
    difficulty,
    myVote,
    rawTimer,
    tint,
    linguistic,
    diffContext,
    compCandidates,
    learnerProfile,
    readingMetrics,
    kanjiRows,
    reviewsData,
    comparison,
    onLists,
    vn,
  ] = await Promise.all([
    getLibraryEntry(user.id, id),
    getSessionsForItem(user.id, id).then(t.titles),
    getLibraryPicks(user.id).then(t.titles),
    getMediaCommunity(id),
    getDifficultyStats(id),
    getMyDifficultyVote(user.id, id),
    getActiveTimerView(user.id).then(t.titles),
    noArt ? null : coverTint(item.coverUrl),
    getLinguisticProfile(jiten, item.type).catch(() => null),
    getDifficultyContext(id).then(t.titles),
    getComparisonCandidates(user.id, id, item.type).then(t.titles),
    getLearnerProfile(user.id).catch(() => null),
    getReadingMetrics(user.id, new Date(0), new Date()),
    getKanjiProgress(user.id),
    getMediaReviews(id, user.id),
    jiten ? getTitleComparison(jiten, item.type, undefined, { mode, mutedTags: mutedTagsOf(user) }).then(t.titles).catch(() => null) : null,
    item.source === "manual" ? { lists: [], total: 0 } : listsWithTitle(id, { id: user.id, mode }),
    getVnForItem(item)
      .then((record) => (record ? buildVnView(record, mode).then(t.titles) : null))
      .catch(() => null),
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
  // Sessions come newest first: the last one is where it started.
  const history =
    sessions.length >= 2
      ? {
          since: dayKey(sessions[sessions.length - 1].startedAt, tz),
          days: new Set(sessions.map((s) => dayKey(s.startedAt, tz))).size,
          longest: Math.max(...sessions.map((s) => s.durationSeconds)),
        }
      : null;
  const finish =
    entry && (entry.status === "active" || entry.status === "paused")
      ? finishEstimate({ sessions, progress: entry.progress, progressUnit: entry.progressUnit, totalAmount: item.totalAmount, totalUnit: item.totalUnit, now: new Date(), tz })
      : null;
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
    slug: item.slug,
    coverUrl: item.coverUrl,
  }));

  const meta = MEDIA_TYPE_META[item.type];

  // Written by the URL importers and the Jiten link (src/lib/sources/types.ts ImportMetadata).
  const jitenDetailKeys = ["Character count", "Word count", "Unique kanji", "Jiten difficulty"];
  const details = Object.fromEntries(
    Object.entries(md.details && typeof md.details === "object" ? (md.details as Record<string, string>) : {})
      // The Jiten card below shows these already.
      .filter(([k]) => !(md.jiten && jitenDetailKeys.includes(k))),
  );
  const links = safeLinks(md.links, item.externalUrl);
  const jitenUrl = safeLinks(md.links).find(([s]) => s === "jiten")?.[1] ?? (item.source === "jiten" ? item.externalUrl : null);
  const jpdbUrl = safeLinks(md.links).find(([s]) => s === "jpdb")?.[1] ?? null;
  const showJpdb = jpdbEnabled();

  const personalFit: string[] = [];
  if (learnerProfile?.level != null && jiten?.difficulty != null) {
    const delta = jiten.difficulty - learnerProfile.level;
    if (delta <= -0.35) personalFit.push(t("Comfort zone (your median {value})", { value: learnerProfile.level.toFixed(1) }));
    else if (delta <= 0.35) personalFit.push(t("Right at your level ({value})", { value: learnerProfile.level.toFixed(1) }));
    else personalFit.push(t("Stretch pick (+{value} above your {value2} median)", { value: delta.toFixed(1), value2: learnerProfile.level.toFixed(1) }));
  }
  if (readingMetrics.charsPerHour && jiten?.characterCount && jiten.characterCount > 0) {
    const estSec = Math.round((jiten.characterCount / readingMetrics.charsPerHour) * 3600);
    personalFit.push(t("~{x} at your {charsPerHour} chars/hr pace", { x: t.duration(estSec), charsPerHour: readingMetrics.charsPerHour }));
  }
  const kanjiLine = kanjiFit(kanjiRows.length, jiten?.uniqueKanji, jiten?.characterCount);
  const readingTime =
    readingMetrics.charsPerHour && jiten?.characterCount ? `~${t.duration(Math.round((jiten.characterCount / readingMetrics.charsPerHour) * 3600))}` : null;
  const stones = (picks: LearnerPick[] | undefined) =>
    (picks ?? []).map((p) => (
      <DiscoverTile key={p.deckId} item={p.result} inLibrary={learnerProfile?.owned.has(p.deckId)} sizes="152px" className="w-[152px] shrink-0" />
    ));

  const studiedKanjiSet = new Set(kanjiRows.map((k) => k.kanji));
  const transcriptKanji = transcriptAnalysis?.kanjiChars ? [...transcriptAnalysis.kanjiChars] : [];
  const kanjiCoverage: KanjiCoverageSummary | null =
    transcriptKanji.length > 0 && studiedKanjiSet.size > 0
      ? {
          known: transcriptKanji.filter((ch) => studiedKanjiSet.has(ch)).length,
          total: transcriptKanji.length,
          pct: Math.round((transcriptKanji.filter((ch) => studiedKanjiSet.has(ch)).length / transcriptKanji.length) * 100),
        }
      : null;
  const showTranscriptSection =
    Boolean(transcriptAnalysis) ||
    item.type === "youtube" ||
    item.type === "podcast" ||
    item.type === "anime" ||
    item.type === "movie" ||
    item.type === "series";
  const canFetchYouTubeCaptions =
    item.source === "youtube" &&
    Boolean(item.sourceId) &&
    !item.sourceId!.startsWith("channel:") &&
    !item.sourceId!.startsWith("playlist:");

  return (
    // isolate: the cover wash sits at z -10 inside this page, never behind the layout's own background.
    // isolate: the cover wash sits at z -10 inside this page, never behind the layout's own background.
    // isolate: the cover wash sits at z -10 inside this page, never behind the layout's own background.
    // isolate: the cover wash sits at z -10 inside this page, never behind the layout's own background.
    // isolate: the cover wash sits at z -10 inside this page, never behind the layout's own background.
    // isolate: the cover wash sits at z -10 inside this page, never behind the layout's own background.
    // isolate: the cover wash sits at z -10 inside this page, never behind the layout's own background.
    // isolate: the cover wash sits at z -10 inside this page, never behind the layout's own background.
    <div className="relative isolate grid gap-8" style={tint ? ({ "--tint": tint } as CSSProperties) : undefined}>
      {tint && <div aria-hidden className="cover-wash pointer-events-none absolute inset-x-0 -top-8 -z-10 h-[42rem]" />}

      {/* The same header as the public title page: key art, or the blurred cover, dissolving into the page. */}
      <TitleHeader banner={item.bannerUrl} cover={item.coverUrl} noArt={noArt} title={item.title} type={item.type}>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-meta text-dim">
          <span>
            {t(meta.label)}
            {item.year ? ` · ${item.year}` : ""}
            {item.totalAmount && item.totalUnit ? ` · ${t.amount(item.totalAmount, item.totalUnit)}` : ""}
          </span>
          {item.source !== "manual" && item.externalUrl && (
            <a href={item.externalUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 hover:text-foreground">
              {/* TMDB's terms require visible attribution, not just a text mention
                  — see src/components/media/tmdb-logo.tsx. */}
              {item.source === "tmdb" ? <TmdbLogo className="h-3.5 w-auto" /> : SOURCE_LABELS[item.source]} <ExternalLink className="size-3" />
            </a>
          )}
          {/* The page to share: it works for people without an account. */}
          {item.source !== "manual" && (
            <Link href={titlePath(item)} className="hover:text-foreground">
              {t("Public page")}
            </Link>
          )}
        </div>
        <h1 className="mt-1 text-2xl font-semibold sm:text-4xl">{item.title}</h1>
        {item.titleNative && (
          <p className="mt-1 text-base text-muted-foreground sm:text-lg" lang={t.locale === "ja" ? "en" : "ja"}>
            {item.titleNative}
          </p>
        )}
      </TitleHeader>

      {/* Once it's in the library, the timer/log card below is the one place to record
          time against it — a second button up here would just be the same action twice. */}
      {(!entry || item.source !== "manual") && (
        <div className="flex flex-wrap items-center gap-3">
          {!entry && (
            <>
              <AddToLibraryButton mediaItemId={item.id} />
              <LogSessionButton entries={picks} tz={tz} defaultMediaType={item.type} variant="outline" />
            </>
          )}
          {/* Titles typed in by hand are private to whoever made them, so they can't go on a list. */}
          {item.source !== "manual" && (
            <AddToList
              target={{ mediaItemId: item.id }}
              trigger={
                <Button variant="outline">
                  <ListPlus /> {t("Add to list")}
                </Button>
              }
            />
          )}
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

        <Panel plain title="Jiten.moe">
          <JitenCard mediaItemId={item.id} stats={jiten} deckUrl={jitenUrl} defaultQuery={t.locale === "ja" ? item.title : (item.titleNative ?? item.title)} readOnly={isOthersManualItem(item, user.id)} />
        </Panel>
      </div>

      {vn && (
        <div className="grid items-start gap-6 lg:grid-cols-2">
          <Panel plain title={t("Visual novel details")} description={t("From VNDB")}>
            <VnSpecs vn={vn} characters={jiten?.characterCount ? formatNumber(jiten.characterCount) : null} readingTime={readingTime} signedIn />
          </Panel>
          <Panel plain title={t("Tags")}>
            <VnTags tags={vn.tags} linked />
          </Panel>
          {vn.screenshots.length > 0 && (
            <Panel plain title={t("Screenshots")}>
              <VnScreenshots title={item.title} shots={vn.screenshots} />
            </Panel>
          )}
          {vn.relations.length > 0 && (
            <Panel plain title={t("Same series")}>
              <VnRelations relations={vn.relations} signedIn />
            </Panel>
          )}
        </div>
      )}

      {community.learners > 0 && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <div className="flex -space-x-2">
            {community.recent.slice(0, 6).map((m) => (
              <Link key={m.userId} href={`/u/${m.username}`} title={m.name}>
                <Avatar name={m.name} image={m.image} size="sm" className="ring-2 ring-background" />
              </Link>
            ))}
          </div>
          <p className="text-sm text-muted-foreground">
            {rich(t("<s>{n}</s> member logged {time} here|<s>{n}</s> members logged {time} here", { n: community.learners, time: t.duration(community.seconds) }), {
              s: (c) => <span className="font-medium text-foreground">{c}</span>,
            })}
            {community.avgRating != null && (
              <>
                {rich(t("· <s>{value}</s>/10 average rating", { value: community.avgRating.toFixed(1) }), {
                  s: (c) => <span className="font-medium text-foreground">{c}</span>,
                })}
              </>
            )}
          </p>
        </div>
      )}

      <TimerCard timer={timer} entries={picks} tz={tz} fixedItem={entry ? { mediaItemId: item.id, mediaType: item.type } : undefined} />

      <StatStrip
        stats={[
          { label: t("Your time"), value: t.duration(totalSeconds), hero: totalSeconds > 0 },
          {
            label: t("Sessions"),
            value: sessions.length,
            hint: sessions.length ? t("{time} average", { time: t.duration(totalSeconds / sessions.length) }) : undefined,
          },
          ...(finish
            ? [
                {
                  label: t("Time left"),
                  value: t("~{time}", { time: t.duration(finish.secondsLeft) }),
                  hint: finish.finishKey ? t("done around {date} at this pace", { date: t.date(finish.finishKey) }) : t("at your pace on this title"),
                },
              ]
            : []),
          ...[...amountByUnit.entries()].slice(0, 2).map(([u, n]) => ({
            label: t("{x} logged", { x: t(UNIT_LABELS[u as keyof typeof UNIT_LABELS]) }),
            value: formatNumber(n),
          })),
        ]}
      />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <Card>
          <CardHeader>
            <CardTitle>{entry ? t("In your library") : t("Not in your library")}</CardTitle>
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
                finishShare={isOthersManualItem(item, user.id) ? undefined : {
                  username: user.username ?? null,
                  siteUrl: getSiteUrl(),
                  mediaItemId: item.id,
                  slug: item.slug,
                  title: item.title,
                  titleNative: item.titleNative,
                  totalSeconds,
                  jitenDifficulty: jiten?.difficulty ?? null,
                  difficultyStats: difficulty,
                  myVote,
                  comparisonCandidates: compCandidates,
                }}
              />
            ) : (
              <p className="text-sm text-muted-foreground">{t("Add it to track status and progress.")}</p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{t("Your sessions")}</CardTitle>
            {history && (
              <CardDescription>
                {t("Since {date} · on {n} day · longest {time}|Since {date} · on {n} days · longest {time}", {
                  date: t.date(history.since),
                  n: history.days,
                  time: t.duration(history.longest),
                })}
              </CardDescription>
            )}
          </CardHeader>
          <CardContent>
            <SessionList sessions={sessionViews} entries={picks} tz={tz} emptyText={t("No time logged on this yet.")} />
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        {!isOthersManualItem(item, user.id) && (
          <Panel plain title={t("Difficulty")}>
            <div className="grid gap-4">
              <DifficultyVote mediaItemId={item.id} initialAverage={difficulty.average} initialCount={difficulty.count} initialVote={myVote} />
              {/* Jiten's own estimate, labelled as such and kept apart from the community vote. */}
              {jiten?.difficulty != null && (
                <p className="text-xs text-muted-foreground">
                  {rich(t("Jiten.moe estimate: <s>{value} / 5</s>", { value: jiten.difficulty.toFixed(2) }), {
                    s: (c) => <span className="font-medium text-foreground tabular-nums">{c}</span>,
                  })}
                </p>
              )}
              {personalFit.length > 0 && (
                <p className="text-xs text-muted-foreground">
                  {rich(t("For you: <s>{x}</s>", { x: personalFit.join(" · ") }), {
                    s: (c) => <span className="text-foreground">{c}</span>,
                  })}
                </p>
              )}
              {kanjiLine && <p className="text-xs text-muted-foreground">{kanjiLine}</p>}
              <DifficultyCompare
                targetId={item.id}
                targetTitle={item.title}
                initialScale={diffContext.scale}
                initialComparisons={diffContext.comparisons}
                harderThan={diffContext.harderThan}
                easierThan={diffContext.easierThan}
                candidates={compCandidates}
              />
            </div>
          </Panel>
        )}

        {entry && (
          <Panel plain title={t("Milestones")}>
            <Milestones libraryEntryId={entry.id} mediaItemId={item.id} items={milestones} />
          </Panel>
        )}
      </div>

      {!isOthersManualItem(item,user.id) && (item.source === "podcast_rss" || (item.source === "tmdb" && item.sourceId?.startsWith("tv:")) || (jiten && !jiten.channelBaseline && ["anime","series","podcast"].includes(item.type))) && (
        <EpisodeLog id={item.id} source={item.source === "tmdb" ? "TMDB" : item.source === "podcast_rss" ? "RSS" : "Jiten"} />
      )}
      {linguistic && <LinguisticProfile profile={linguistic} />}

      {comparison && <SteppingStones groups={{ easier: stones(comparison.easier), similar: stones(comparison.similar), harder: stones(comparison.harder) }} />}

      {onLists.lists.length > 0 && (
        <Rail title={t("On {n} community list|On {n} community lists", { n: onLists.total })}>
          {onLists.lists.map((l) => (
            <ListCard key={l.id} list={l} className="w-72 shrink-0" />
          ))}
        </Rail>
      )}

      {item.source === "youtube" && /^[\w-]{11}$/.test(item.sourceId ?? "") && md.broadcast !== "live" && md.broadcast !== "upcoming" && (
        <VideoProgress id={item.id} userId={user.id} runtime={typeof md.lengthSeconds === "number" ? md.lengthSeconds : null} />
      )}
      {showTranscriptSection && (
        <TranscriptAnalysisCard
          mediaItemId={item.id}
          analysis={transcriptAnalysis}
          canAnalyze={!isOthersManualItem(item, user.id)}
          canFetchYouTube={canFetchYouTubeCaptions}
          kanjiCoverage={kanjiCoverage}
        />
      )}

      {!isOthersManualItem(item, user.id) && (
        <MediaReviews
          mediaItemId={item.id}
          initialReviews={reviewsData.reviews}
          initialMyReview={reviewsData.myReview}
          viewerId={user.id}
          canWrite
          defaultStatus={entry?.status ?? null}
        />
      )}
    </div>
  );
}
