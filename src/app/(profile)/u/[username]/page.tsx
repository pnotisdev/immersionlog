import type { CSSProperties } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ImageIcon, Link2 } from "lucide-react";
import { getBannerChoice, resolveBanner } from "@/lib/banner-queries";
import { coverTint } from "@/lib/cover-tint";
import { dayKey, presetRange } from "@/lib/dates";
import { formatDuration, formatMonthYear, formatNumber, pluralize } from "@/lib/format";
import { listRecentMilestones } from "@/lib/milestones-queries";
import { countPublishedPosts, listPosts } from "@/lib/post-queries";
import { platformLabel } from "@/lib/profile-links";
import { getProgression } from "@/lib/progression-queries";
import { getHeatmapActivity, getLibrary, getTopItems, getTypeBreakdown } from "@/lib/queries";
import { getPublicUser, getUserRank } from "@/lib/ranking-queries";
import { getSiteUrl } from "@/lib/site";
import { getFeed, getFollowCounts, isFollowing, listFollowConnections } from "@/lib/social-queries";
import { getSession } from "@/lib/session";
import { USERNAME_RE } from "@/lib/username";
import { Panel, PanelLink } from "@/components/layout/panel";
import { ActivityFeed } from "@/components/community/activity-feed";
import { FollowButton } from "@/components/community/follow-button";
import { ProfileTabs } from "@/components/community/profile-tabs";
import { MediaCard } from "@/components/library/media-card";
import { ArtBanner } from "@/components/media/art-banner";
import { Rail } from "@/components/media/scroll-rail";
import { LevelPill } from "@/components/progression/level-card";
import { MilestoneList } from "@/components/progression/milestone-list";
import { Avatar } from "@/components/ranking/avatar";
import { ActivityHeatmap } from "@/components/stats/activity-heatmap";
import { SplitBar, StatStrip } from "@/components/stats/stat-strip";
import { TypeBars } from "@/components/stats/type-bars";
import { TopTitles } from "@/components/stats/top-titles";
import { Button } from "@/components/ui/button";
import { CopyButton } from "@/components/ui/copy-button";
import { EmbedCard } from "@/components/community/embed-card";
import { PostList } from "@/components/posts/post-list";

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

  const [progression, heat, breakdown, top, rank, counts, following, feed, library, followers, highlights, bannerChoice, recentPosts, postCount] = await Promise.all([
    getProgression(u.id, tz, now, u.streakGraceEnabled),
    getHeatmapActivity(u.id, tz, now),
    getTypeBreakdown(u.id, all.from, all.to),
    getTopItems(u.id, all.from, all.to, 8),
    getUserRank(u.id, { from: month.from, to: month.to }),
    getFollowCounts(u.id),
    isSelf || !viewer ? Promise.resolve(false) : isFollowing(viewer.id, u.id),
    // getFeed only uses viewerId for own-post/kudos-given checks — both no-ops for a
    // logged-out visitor, so "" is safe here (see src/lib/social-queries.ts:47-111).
    getFeed(viewer?.id ?? "", { ofUser: u.id, limit: 8 }),
    getLibrary(u.id),
    listFollowConnections(u.id, "followers", 10),
    listRecentMilestones(u.id, 6),
    getBannerChoice(u.id),
    listPosts(viewer?.id ?? "", { authorId: u.id, limit: 3 }),
    countPublishedPosts(u.id),
  ]);

  const active = library.filter((e) => e.status === "active");
  const finished = library
    .filter((e) => e.status === "finished")
    .sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0) || (b.finishedAt ?? "").localeCompare(a.finishedAt ?? ""));
  // Their own pick, or art from whatever they've sunk the most hours into.
  const banner = resolveBanner(u.id, bannerChoice, top);
  // The page takes the colour of the banner art (an upload has none to measure, so goes without).
  const tint = banner.source === "upload" ? null : await coverTint(banner.url);
  const firstName = u.name.split(" ")[0];
  const currentYear = dayKey(now, tz).slice(0, 4);

  const card = (e: (typeof library)[number]) => ({
    mediaItemId: e.mediaItemId,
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

  // Two controls at most, so the row fits beside the avatar on a 375px phone: the one
  // thing to do (follow / edit) and sharing. Library and Report are tabs below.
  const actions = (
    <div className="flex items-center gap-2">
      {isSelf ? (
        <Button render={<Link href="/settings" />} nativeButton={false} variant="outline">
          Edit profile
        </Button>
      ) : viewer ? (
        <FollowButton userId={u.id} initialFollowing={following} />
      ) : (
        // Logged-out visitor: "Follow" has nothing to act on yet, so it's a plain
        // signup link styled the same as the real button.
        <Button render={<Link href="/signup" />} nativeButton={false}>
          Follow
        </Button>
      )}
      <CopyButton value={`${getSiteUrl()}/u/${u.username}`} label="Share" copiedLabel="Link copied" size="default" />
    </div>
  );

  return (
    // isolate: the wash sits at z -10 inside this page, never behind the layout's own background.
    <div className="relative isolate grid gap-8" style={tint ? ({ "--tint": tint } as CSSProperties) : undefined}>
      {tint && <div aria-hidden className="cover-wash pointer-events-none absolute inset-x-0 -top-8 -z-10 h-[42rem]" />}
      <header>
        <ArtBanner banner={banner} priority className="h-44 sm:h-72">
          {isSelf && (
            <Link
              href="/settings#banner"
              aria-label="Edit banner"
              className="absolute top-3 right-3 inline-flex h-8 items-center gap-1.5 rounded-sm bg-black/45 px-2.5 text-xs font-medium text-white backdrop-blur-sm transition-colors hover:bg-black/60 sm:px-3"
            >
              {/* Icon-only on phones, where a label would sit on top of a centred cover. */}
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
            {/* One level chip, not three — reading/listening levels are a tooltip away, not
                three chips of equal weight (redesign.md §5.7). */}
            <LevelPill
              info={progression.overall}
              title={`Reading Lv ${progression.reading.level} · Listening Lv ${progression.listening.level}`}
            />
            {isSelf && <span className="text-meta text-dim">you</span>}
          </div>
          <p className="mt-0.5 text-meta text-dim">@{u.username}</p>

          {u.bio && <p className="mt-3 max-w-2xl text-sm leading-relaxed">{u.bio}</p>}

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
            {/* Any zero count disappears rather than rendering "0 followers" (redesign.md §7). */}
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
            {/* Global rank stays hidden until the cohort has a handful of active learners. */}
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

      {/* The heatmap is the most ownable object in the product — the hero of the
          profile, not a footnote between two lists (redesign.md §3.3, §5.7). */}
      <ActivityHeatmap activity={heat} />

      {active.length > 0 && (
        <Rail title={isSelf ? "You're immersing in" : `${firstName} is immersing in`} label="Currently immersing in">
          {active.slice(0, 16).map((e) => (
            <div key={e.id} className="w-[152px] shrink-0">
              <MediaCard item={card(e)} />
            </div>
          ))}
        </Rail>
      )}

      {/* Plain sections, not boxes: the heatmap above is the one framed object on the page. */}
      <div className="grid items-start gap-10 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:gap-12">
        <div className="grid gap-10">
          {recentPosts.items.length > 0 && (
            <Panel
              plain
              title="Posts"
              action={postCount > recentPosts.items.length ? <PanelLink href={`/u/${u.username}/posts`}>All {postCount}</PanelLink> : undefined}
            >
              <PostList posts={recentPosts.items} viewerId={viewer?.id ?? ""} showAuthor={false} emptyText="" />
            </Panel>
          )}

          <Panel plain title="Most time spent on" description="All time">
            <TopTitles
              items={top.map((t) => ({ ...t, detail: `${t.count} session${t.count === 1 ? "" : "s"}` }))}
              emptyText="No sessions logged yet."
            />
          </Panel>

          <Panel plain title="Recent sessions">
            <ActivityFeed
              items={feed.items}
              viewerId={viewer?.id ?? ""}
              showAuthor={false}
              emptyText={isSelf ? "You haven't logged anything yet." : `${u.name} hasn't logged anything yet.`}
            />
          </Panel>
        </div>

        <div className="grid gap-10">
          {breakdown.length > 0 && (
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

          {finished.length > 0 && (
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

          {/* Omitted entirely when there are none — a milestone list only exists once
              someone's added one, never as an empty prompt. */}
          {highlights.length > 0 && (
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
