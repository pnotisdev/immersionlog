import type { CSSProperties } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { inArray } from "drizzle-orm";
import { Download, ImageIcon, Link2, Settings } from "lucide-react";
import { db } from "@/db";
import { mediaItems } from "@/db/schema";
import { getBannerChoice, resolveBanner } from "@/lib/banner-queries";
import { getSeasonalBingo } from "@/lib/bingo-queries";
import { coverTint } from "@/lib/cover-tint";
import { dayKey, presetRange } from "@/lib/dates";
import { jlptBandForDifficulty } from "@/lib/difficulty-elo";
import { formatDuration, formatMonthYear, formatNumber, pluralize } from "@/lib/format";
import { getGrammarProgress } from "@/lib/grammar-queries";
import { getKanjiProgress } from "@/lib/kanji-queries";
import { getLearnerProfile } from "@/lib/learner-picks";
import { isOneOffYouTubeVideo, MEDIA_TYPE_META } from "@/lib/media";
import { listRecentMilestones } from "@/lib/milestones-queries";
import { countPublishedPosts, listPosts } from "@/lib/post-queries";
import { accentTintOf, profileThemeAttr, resolveProfileSections, sanitizeProfileConfig } from "@/lib/profile-config";
import { platformLabel } from "@/lib/profile-links";
import { getProgression } from "@/lib/progression-queries";
import { getHeatmapActivity, getLibrary, getTopItems, getTypeBreakdown } from "@/lib/queries";
import { getPublicUser, getUserRank } from "@/lib/ranking-queries";
import { getSiteUrl } from "@/lib/site";
import { getFeed, getFollowCounts, isFollowing, listFollowConnections } from "@/lib/social-queries";
import { getSession } from "@/lib/session";
import { mediaPath, titlePath } from "@/lib/title-path";
import { USERNAME_RE } from "@/lib/username";
import { Panel, PanelLink } from "@/components/layout/panel";
import { ActivityFeed } from "@/components/community/activity-feed";
import { EmbedCard } from "@/components/community/embed-card";
import { FollowButton } from "@/components/community/follow-button";
import { ProfileCustomizer } from "@/components/community/profile-customizer";
import { ProfileTabs } from "@/components/community/profile-tabs";
import { SeasonalBingo } from "@/components/community/seasonal-bingo";
import { MediaCard } from "@/components/library/media-card";
import { ArtBanner } from "@/components/media/art-banner";
import { Poster } from "@/components/media/poster";
import { Rail } from "@/components/media/scroll-rail";
import { PostList } from "@/components/posts/post-list";
import { LevelPill } from "@/components/progression/level-card";
import { MilestoneList } from "@/components/progression/milestone-list";
import { Avatar } from "@/components/ranking/avatar";
import { ActivityHeatmap } from "@/components/stats/activity-heatmap";
import { SplitBar, StatStrip } from "@/components/stats/stat-strip";
import { TopTitles } from "@/components/stats/top-titles";
import { TypeBars } from "@/components/stats/type-bars";
import { Button } from "@/components/ui/button";
import { CopyButton } from "@/components/ui/copy-button";

export async function generateMetadata(props: PageProps<"/u/[username]">) {
  const { username } = await props.params;
  const u = USERNAME_RE.test(username) ? await getPublicUser(username) : null;
  // Shareable (link previews work) but kept out of search results: people chose a
  // public profile for other learners, not for their name to show up on Google.
  return {
    title: u ? u.name : "Profile",
    description: u ? `${u.name}'s Japanese immersion on immersionlog: hours, streak and what they're reading and watching.` : undefined,
    robots: { index: false, follow: true },
  };
}

export default async function ProfilePage(props: PageProps<"/u/[username]">) {
  const session = await getSession();
  const viewer = session?.user ?? null;
  const { username } = await props.params;
  // Cheap guard so an obviously-malformed handle 404s before hitting the database.
  if (!USERNAME_RE.test(username)) notFound();
  const u = await getPublicUser(username);
  if (!u) notFound();

  const isSelf = viewer != null && u.id === viewer.id;
  const now = new Date();
  const tz = u.timezone; // their days, not the viewer's
  const month = presetRange("month", tz, now);
  const all = presetRange("all", tz, now);

  const cfg = sanitizeProfileConfig(u.profileConfig);
  const sections = resolveProfileSections(cfg);
  const favIds = sections.favorites && cfg.favorites?.length ? cfg.favorites : [];

  const [
    progression,
    heat,
    breakdown,
    top,
    rank,
    counts,
    following,
    feed,
    library,
    followers,
    highlights,
    bannerChoice,
    recentPosts,
    postCount,
    favoriteRows,
    kanjiRows,
    grammarRows,
    learnerProfile,
    allPostsForOwner,
    seasonalBingo,
  ] = await Promise.all([
    getProgression(u.id, tz, now, u.streakGraceEnabled),
    getHeatmapActivity(u.id, tz, now),
    getTypeBreakdown(u.id, all.from, all.to),
    getTopItems(u.id, all.from, all.to, 8),
    getUserRank(u.id, { from: month.from, to: month.to }),
    getFollowCounts(u.id),
    isSelf || !viewer ? Promise.resolve(false) : isFollowing(viewer.id, u.id),
    getFeed(viewer?.id ?? "", { ofUser: u.id, limit: 8 }),
    getLibrary(u.id),
    listFollowConnections(u.id, "followers", 10),
    listRecentMilestones(u.id, 6),
    getBannerChoice(u.id),
    listPosts(viewer?.id ?? "", { authorId: u.id, limit: cfg.pinnedPostId ? 10 : 3 }),
    countPublishedPosts(u.id),
    favIds.length > 0
      ? db
          .select({
            id: mediaItems.id,
            slug: mediaItems.slug,
            title: mediaItems.title,
            coverUrl: mediaItems.coverUrl,
            type: mediaItems.type,
            source: mediaItems.source,
          })
          .from(mediaItems)
          .where(inArray(mediaItems.id, favIds))
      : Promise.resolve([]),
    sections.studyStats ? getKanjiProgress(u.id) : Promise.resolve([]),
    sections.studyStats ? getGrammarProgress(u.id) : Promise.resolve([]),
    sections.difficultyProfile ? getLearnerProfile(u.id).catch(() => null) : Promise.resolve(null),
    isSelf ? listPosts(u.id, { authorId: u.id, limit: 30 }) : Promise.resolve(null),
    sections.seasonalBingo ? getSeasonalBingo(u.id, tz, now) : Promise.resolve(null),
  ]);

  const favMap = new Map(favoriteRows.map((r) => [r.id, r]));
  const favorites = favIds.map((id) => favMap.get(id)).filter((x): x is (typeof favoriteRows)[number] => Boolean(x));

  const orderedPosts = (() => {
    if (!cfg.pinnedPostId) return recentPosts.items.slice(0, 3);
    const pinned = recentPosts.items.find((p) => p.id === cfg.pinnedPostId);
    const rest = recentPosts.items.filter((p) => p.id !== cfg.pinnedPostId);
    return (pinned ? [pinned, ...rest] : recentPosts.items).slice(0, 3);
  })();

  const active = library.filter((e) => e.status === "active" && !isOneOffYouTubeVideo(e.mediaItem));
  const finished = library
    .filter((e) => e.status === "finished")
    .sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0) || (b.finishedAt ?? "").localeCompare(a.finishedAt ?? ""));
  // Their own pick, or art from whatever they've sunk the most hours into.
  const banner = resolveBanner(u.id, bannerChoice, top);
  // Custom Japanese palette accent overrides auto tint (and works with uploaded banners too).
  const tint =
    cfg.accent === "none"
      ? null
      : cfg.accent && cfg.accent !== "auto"
        ? accentTintOf(cfg.accent)
        : banner.source === "upload"
          ? null
          : await coverTint(banner.url);
  const firstName = u.name.split(" ")[0];
  const currentYear = dayKey(now, tz).slice(0, 4);

  const kanjiLearned = kanjiRows.length;
  const grammarLearned = grammarRows.length;
  const grammarBurned = grammarRows.filter((g) => g.burned).length;
  const learnerLevel = learnerProfile?.level ?? null;
  const showStudyPanel =
    (sections.studyStats && (kanjiLearned > 0 || grammarLearned > 0)) ||
    (sections.difficultyProfile && learnerLevel != null);

  const card = (e: (typeof library)[number]) => ({
    mediaItemId: e.mediaItemId,
    slug: e.mediaItem.slug,
    title: e.mediaItem.title,
    titleNative: e.mediaItem.titleNative,
    coverUrl: e.mediaItem.coverUrl,
    type: e.mediaItem.type,
    status: e.status,
    progress: e.progress,
    progressUnit: e.progressUnit,
    totalAmount: e.mediaItem.totalAmount,
    totalUnit: e.mediaItem.totalUnit,
    rating: e.rating,
  });

  const favHref = (f: (typeof favorites)[number]) => {
    if (viewer) return mediaPath(f);
    if (f.source !== "manual") return titlePath(f);
    return `/u/${u.username}/library`;
  };

  const actions = (
    <div className="flex flex-wrap items-center justify-end gap-2">
      {isSelf ? (
        <>
          <ProfileCustomizer
            initialBio={u.bio ?? ""}
            initialLinks={u.profileLinks}
            initialConfig={cfg}
            libraryOptions={library.map((e) => ({
              mediaItemId: e.mediaItemId,
              title: e.mediaItem.title,
              type: e.mediaItem.type,
              coverUrl: e.mediaItem.coverUrl,
            }))}
            postOptions={(allPostsForOwner?.items ?? []).map((p) => ({ id: p.id, title: p.title }))}
          />
          <Button render={<Link href="/settings" />} nativeButton={false} variant="ghost" size="icon" aria-label="Account settings" title="Account settings">
            <Settings className="size-4" />
          </Button>
        </>
      ) : viewer ? (
        <FollowButton userId={u.id} initialFollowing={following} />
      ) : (
        <Button render={<Link href="/signup" />} nativeButton={false}>
          Follow
        </Button>
      )}
      <CopyButton value={`${getSiteUrl()}/u/${u.username}`} label="Share" copiedLabel="Link copied" size="default" />
    </div>
  );

  const hasIdentityChips = Boolean(cfg.jlptLevel || cfg.jlptTarget || cfg.learningSince || (cfg.focusTags && cfg.focusTags.length > 0));

  const profileTheme = profileThemeAttr(cfg.accent);

  return (
    // isolate: the wash sits at z -10 inside this page, never behind the layout's own background.
    <div
      className="relative isolate grid gap-8"
      data-profile-theme={profileTheme}
      style={tint ? ({ "--tint": tint } as CSSProperties) : undefined}
    >
      {tint && <div aria-hidden className="cover-wash pointer-events-none absolute inset-x-0 -top-8 -z-10 h-[42rem]" />}
      <header>
        <ArtBanner banner={banner} priority position={cfg.bannerPosition ?? "center"} className="h-44 sm:h-72">
          {isSelf && (
            <Link
              href="/settings#banner"
              aria-label="Edit banner"
              className="absolute top-3 right-3 inline-flex h-8 items-center gap-1.5 rounded-sm bg-black/45 px-2.5 text-xs font-medium text-white backdrop-blur-sm transition-colors hover:bg-black/60 sm:px-3"
            >
              <ImageIcon className="size-3.5" /> <span className="hidden sm:inline">Edit banner</span>
            </Link>
          )}
        </ArtBanner>

        {/* relative: the banner's scrim is absolutely positioned and would paint over this row. */}
        <div className="relative z-10 -mt-10 flex items-end justify-between gap-3 px-3 sm:-mt-12 sm:px-6">
          <Avatar name={u.name} image={u.image} size="xl" className="size-20 ring-4 ring-background sm:size-24" />
          <div className="pb-1">{actions}</div>
        </div>

        <div className="mt-3 px-3 sm:px-6">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
            <h1 className="text-h1 font-semibold sm:text-[1.75rem] sm:leading-9">{u.name}</h1>
            <LevelPill
              info={progression.overall}
              title={`Reading Lv ${progression.reading.level} · Listening Lv ${progression.listening.level}`}
            />
            {isSelf && <span className="text-meta text-dim">you</span>}
          </div>
          <p className="mt-0.5 text-meta text-dim">@{u.username}</p>

          {cfg.tagline && (
            <p
              className="mt-1.5 text-sm font-medium text-foreground/85"
              lang={/[\u3040-\u30ff\u4e00-\u9fff]/.test(cfg.tagline) ? "ja" : undefined}
            >
              {cfg.tagline}
            </p>
          )}

          {hasIdentityChips && (
            <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-xs">
              {(cfg.jlptLevel || cfg.jlptTarget) && (
                <span className="inline-flex items-center rounded-sm border border-primary/30 bg-accent/60 px-2.5 py-0.5 font-medium text-accent-foreground">
                  {cfg.jlptLevel ? (cfg.jlptLevel === "Native" ? "Native / Fluent" : `JLPT ${cfg.jlptLevel}`) : "Studying"}
                  {cfg.jlptTarget && cfg.jlptTarget !== cfg.jlptLevel ? ` → ${cfg.jlptTarget}` : ""}
                </span>
              )}
              {cfg.learningSince && (
                <span className="inline-flex items-center rounded-sm border border-border bg-surface px-2.5 py-0.5 text-muted-foreground">
                  Learning since {cfg.learningSince}
                </span>
              )}
              {cfg.focusTags?.map((tag) => (
                <span key={tag} className="inline-flex items-center rounded-sm border border-border bg-surface px-2.5 py-0.5 text-muted-foreground">
                  {tag}
                </span>
              ))}
            </div>
          )}

          {u.bio && <p className="mt-3 max-w-2xl whitespace-pre-line text-sm leading-relaxed">{u.bio}</p>}

          {u.profileLinks.length > 0 && (
            <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1.5">
              {u.profileLinks.map((link) => (
                <a
                  key={link.url}
                  href={link.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
                >
                  <Link2 className="size-3.5" />
                  {platformLabel(link.platform)}
                </a>
              ))}
            </div>
          )}

          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-muted-foreground">
            {counts.followers > 0 && (
              <span>
                <span className="font-medium text-foreground tabular-nums">{formatNumber(counts.followers)}</span> followers
              </span>
            )}
            {counts.following > 0 && (
              <span>
                <span className="font-medium text-foreground tabular-nums">{formatNumber(counts.following)}</span> following
              </span>
            )}
            {rank.rank && rank.total >= 5 && (
              <Link href="/ranking" className="hover:text-foreground">
                <span className="font-medium text-foreground">#{rank.rank}</span> this month
              </Link>
            )}
            <span>Tracking since {formatMonthYear(progression.firstDay ?? u.createdAt.toISOString().slice(0, 10))}</span>
            {followers.length > 0 && (
              <span className="flex items-center gap-2">
                <span className="flex -space-x-1.5">
                  {followers.slice(0, 6).map((f) => (
                    <Link key={f.userId} href={`/u/${f.username}`} title={f.name}>
                      <Avatar name={f.name} image={f.image} size="xs" className="ring-2 ring-background" />
                    </Link>
                  ))}
                </span>
                <span className="text-meta text-dim">follow {isSelf ? "you" : firstName}</span>
              </span>
            )}
          </div>
        </div>

        <ProfileTabs username={u.username!} active="overview" year={currentYear} libraryCount={library.length} postCount={postCount} />
      </header>

      <StatStrip
        stats={[
          { label: "Time immersed", value: formatDuration(progression.totals.total), hero: true },
          {
            label: "Current streak",
            value: `${progression.currentStreak}d`,
            hint: `longest ${progression.longestStreak} day${progression.longestStreak === 1 ? "" : "s"}`,
          },
          { label: "Daily average", value: formatDuration(progression.dailyAverage), hint: `${progression.activeDays} active days` },
          { label: "Titles tracked", value: formatNumber(library.length), hint: `${finished.length} finished` },
        ]}
      />

      {sections.heatmap && <ActivityHeatmap activity={heat} grace={u.streakGraceEnabled} />}

      {sections.favorites && favorites.length > 0 && (
        cfg.favoritesLayout === "grid3x3" ? (
          <Panel
            plain
            title="Favorites"
            description="Curated favorites"
            action={
              u.username ? (
                <div className="flex items-center gap-2">
                  <a
                    href={`/u/${u.username}/favorites-3x3.png?download=1`}
                    className="inline-flex h-7 items-center gap-1.5 rounded-md border border-border bg-surface px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-muted"
                  >
                    <Download className="size-3.5" /> 3×3 PNG
                  </a>
                  <CopyButton value={`${getSiteUrl()}/u/${u.username}/favorites-3x3.png`} label="Share image" copiedLabel="Copied" size="sm" />
                </div>
              ) : undefined
            }
          >
            <div className="grid max-w-xl grid-cols-3 gap-2.5 sm:gap-3">
              {favorites.slice(0, 9).map((f) => (
                <Link key={f.id} href={favHref(f)} className="group relative block">
                  <Poster src={f.coverUrl} title={f.title} type={f.type} sizes="180px" />
                  <div className="pointer-events-none absolute inset-x-0 bottom-0 rounded-b-md bg-gradient-to-t from-black/80 via-black/40 to-transparent p-2 opacity-0 transition-opacity group-hover:opacity-100">
                    <p className="line-clamp-2 text-xs font-medium text-white">{f.title}</p>
                  </div>
                </Link>
              ))}
            </div>
          </Panel>
        ) : (
          <Rail
            title="Favorites"
            label="Favorite titles"
            action={
              u.username ? (
                <a
                  href={`/u/${u.username}/favorites-3x3.png?download=1`}
                  className="inline-flex items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-foreground"
                >
                  <Download className="size-3.5" /> Download 3×3 PNG
                </a>
              ) : undefined
            }
          >
            {favorites.slice(0, 9).map((f) => (
              <Link key={f.id} href={favHref(f)} className="group block w-[152px] shrink-0">
                <Poster src={f.coverUrl} title={f.title} type={f.type} sizes="152px" />
                <p className="mt-1.5 line-clamp-2 h-10 text-h3 leading-snug font-semibold group-hover:text-primary">{f.title}</p>
                <p className="truncate text-meta text-dim">{MEDIA_TYPE_META[f.type].label}</p>
              </Link>
            ))}
          </Rail>
        )
      )}

      {sections.currentlyImmersing && active.length > 0 && (
        <Rail title={isSelf ? "You're immersing in" : `${firstName} is immersing in`} label="Currently immersing in">
          {active.slice(0, 16).map((e) => (
            <div key={e.id} className="w-[152px] shrink-0">
              <MediaCard item={card(e)} />
            </div>
          ))}
        </Rail>
      )}

      {seasonalBingo && (isSelf || seasonalBingo.completedCount > 0) && (
        <SeasonalBingo bingo={seasonalBingo} username={u.username} siteUrl={getSiteUrl()} />
      )}

      {showStudyPanel && (
        <Panel plain title="Japanese study & level">
          <dl className="flex flex-wrap gap-x-10 gap-y-4">
            {sections.studyStats && kanjiLearned > 0 && (
              <div>
                <dt className="text-meta text-dim">Jōyō kanji studied</dt>
                <dd className="mt-0.5 text-h2 font-semibold tabular-nums">
                  {formatNumber(kanjiLearned)} <span className="text-sm font-normal text-muted-foreground">/ 2,136</span>
                </dd>
              </div>
            )}
            {sections.studyStats && grammarLearned > 0 && (
              <div>
                <dt className="text-meta text-dim">Grammar points</dt>
                <dd className="mt-0.5 text-h2 font-semibold tabular-nums">
                  {formatNumber(grammarLearned)} learned
                  {grammarBurned > 0 && <span className="text-sm font-normal text-muted-foreground"> · {formatNumber(grammarBurned)} burned</span>}
                </dd>
              </div>
            )}
            {sections.difficultyProfile && learnerLevel != null && (
              <div>
                <dt className="text-meta text-dim">Comfort difficulty</dt>
                <dd className="mt-0.5 text-h2 font-semibold tabular-nums">
                  {learnerLevel.toFixed(1)} / 5{" "}
                  <span className="text-sm font-normal text-muted-foreground">· {jlptBandForDifficulty(learnerLevel).jlpt}</span>
                </dd>
              </div>
            )}
          </dl>
        </Panel>
      )}

      {/* Plain sections, not boxes: the heatmap above is the one framed object on the page. */}
      <div className="grid items-start gap-10 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:gap-12">
        <div className="grid gap-10">
          {orderedPosts.length > 0 && (
            <Panel
              plain
              title="Posts"
              action={postCount > orderedPosts.length ? <PanelLink href={`/u/${u.username}/posts`}>All {postCount}</PanelLink> : undefined}
            >
              <PostList posts={orderedPosts} viewerId={viewer?.id ?? ""} showAuthor={false} pinnedId={cfg.pinnedPostId} emptyText="" />
            </Panel>
          )}

          {sections.topTitles && (
            <Panel
              plain
              title="Most time spent on"
              description="All time"
              action={
                isSelf && favorites.length === 0 && top.length >= 3 && u.username ? (
                  <a
                    href={`/u/${u.username}/favorites-3x3.png?download=1`}
                    className="inline-flex items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-foreground"
                  >
                    <Download className="size-3.5" /> 3×3 PNG
                  </a>
                ) : undefined
              }
            >
              <TopTitles
                items={top.map((t) => ({ ...t, detail: `${t.count} session${t.count === 1 ? "" : "s"}` }))}
                emptyText="No sessions logged yet."
              />
            </Panel>
          )}

          {sections.recentSessions && (
            <Panel plain title="Recent sessions">
              <ActivityFeed
                items={feed.items}
                viewerId={viewer?.id ?? ""}
                showAuthor={false}
                emptyText={isSelf ? "You haven't logged anything yet." : `${u.name} hasn't logged anything yet.`}
              />
            </Panel>
          )}
        </div>

        <div className="grid gap-10">
          {sections.mediaSplit && breakdown.length > 0 && (
            <Panel plain title={isSelf ? "What you immerse in" : `What ${firstName} immerses in`} description="All time">
              <SplitBar
                segments={[
                  { label: "Reading", seconds: progression.totals.reading, color: "bg-d-reading" },
                  { label: "Listening", seconds: progression.totals.listening, color: "bg-d-listening" },
                ]}
              />
              <div className="mt-5">
                <TypeBars rows={breakdown} limit={6} />
              </div>
            </Panel>
          )}

          {sections.finished && finished.length > 0 && (
            <Panel
              plain
              title="Finished"
              action={<PanelLink href={`/u/${u.username}/library?status=finished`}>{pluralize(finished.length, "title")}</PanelLink>}
            >
              <div className="grid grid-cols-3 gap-x-3 gap-y-4 sm:grid-cols-6 lg:grid-cols-3">
                {finished.slice(0, 6).map((e) => (
                  <MediaCard key={e.id} item={card(e)} />
                ))}
              </div>
            </Panel>
          )}

          {sections.highlights && highlights.length > 0 && (
            <Panel plain title="Highlights">
              <MilestoneList milestones={highlights} />
            </Panel>
          )}

          {isSelf && u.username && progression.totals.total > 0 && (
            <div id="embed" className="scroll-mt-24">
              <EmbedCard base={getSiteUrl()} username={u.username} />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
