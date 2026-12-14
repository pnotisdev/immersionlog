import type { CSSProperties } from "react";
import Link from "next/link";
import { CalendarDays, ChevronLeft, ChevronRight, List } from "lucide-react";
import { isAdultCover } from "@/lib/adult-cover";
import { coverTint } from "@/lib/cover-tint";
import { dayKey, dayStart, eachDayKey, presetRange } from "@/lib/dates";
import { formatDuration, pluralize } from "@/lib/format";
import { getGrammarDueCount } from "@/lib/grammar-queries";
import { getKanjiDueCount } from "@/lib/kanji-queries";
import { challengePicks, getLearnerProfile, goodFirstAnime, similarDifficulty, type LearnerPick } from "@/lib/learner-picks";
import { MEDIA_TYPE_META } from "@/lib/media";
import { xpForLevel } from "@/lib/progression";
import { getProgression } from "@/lib/progression-queries";
import { getAllTimeDailyTotals, getGoalsWithProgress, getSessionsInRange, sumDuration } from "@/lib/queries";
import { formatKeyRange } from "@/lib/range-params";
import { getUserRank } from "@/lib/ranking-queries";
import { percentDelta } from "@/lib/report";
import { requireUser } from "@/lib/session";
import { getFeed } from "@/lib/social-queries";
import { mediaPath } from "@/lib/title-path";
import { getTrackerData } from "@/lib/tracker-data";
import { getActiveTimerView } from "@/lib/view-models";
import { cn } from "@/lib/utils";
import { KudosButton } from "@/components/community/kudos-button";
import { DiscoverTile } from "@/components/discover/discover-tile";
import { Panel, PanelLink } from "@/components/layout/panel";
import { SectionBoundary } from "@/components/layout/section-boundary";
import { LevelPill } from "@/components/progression/level-card";
import { Avatar } from "@/components/ranking/avatar";
import { Meter, StatTile, WeekSpark } from "@/components/reports/stat-tile";
import { toSessionView } from "@/components/sessions/types";
import { ContinueShelf } from "@/components/tracker/continue-shelf";
import { DashboardTip } from "@/components/tracker/dashboard-tip";
import { EntryBar } from "@/components/tracker/entry-bar";
import { EntryList } from "@/components/tracker/entry-list";
import { OnboardingCard } from "@/components/tracker/onboarding-card";
import { StreakDots } from "@/components/tracker/streak-dots";
import { WeekCalendar } from "@/components/tracker/week-calendar";

export const metadata = { title: "Timer" };

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function shiftKey(key: string, days: number) {
  const d = new Date(`${key}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
function mondayOf(key: string) {
  return shiftKey(key, -((new Date(`${key}T00:00:00Z`).getUTCDay() + 6) % 7));
}

async function pickNextUp(userId: string): Promise<LearnerPick | null> {
  try {
    const profile = await getLearnerProfile(userId);
    if (profile.anchor) {
      const sim = await similarDifficulty(profile.anchor.row, profile.owned);
      if (sim.length > 0) return sim[0];
    }
    if (profile.level != null) {
      const ch = await challengePicks(profile);
      if (ch.length > 0) return ch[0];
    }
    const first = await goodFirstAnime(profile.owned);
    return first[0] ?? null;
  } catch {
    return null;
  }
}

/**
 * Home is the timer, the way Toggl's is: a quiet personal header + the entry bar on top,
 * a strip of numbers for today, this week and streak, an art-led "Jump back in" shelf,
 * then the time entries beside a compact engagement rail (reviews due, community pulse,
 * extra goals and a next-up pick).
 */
export default async function TimerPage(props: PageProps<"/dashboard">) {
  const user = await requireUser();
  const tz = user.timezone ?? "UTC";
  const sp = await props.searchParams;
  const now = new Date();
  const todayKey = dayKey(now, tz);
  const thisMonday = mondayOf(todayKey);
  const lastMonday = shiftKey(thisMonday, -7);

  const view = sp.view === "calendar" ? "calendar" : "list";
  const weekParam = typeof sp.week === "string" && DATE_RE.test(sp.week) ? mondayOf(sp.week) : thisMonday;
  const calWeek = weekParam > thisMonday ? thisMonday : weekParam;

  // The list shows this week and last; the calendar its own week.
  const listFrom = dayStart(lastMonday, tz);
  const rangeFrom = view === "calendar" ? dayStart(calWeek, tz) : listFrom;
  const rangeTo = view === "calendar" ? dayStart(shiftKey(calWeek, 7), tz) : dayStart(shiftKey(todayKey, 1), tz);
  const monthRange = presetRange("month", tz, now);

  const [tracker, sessions, weekDaily, progression, goals, grammarDue, kanjiDue, rawTimer, lastWeekSec, monthRank, followingFeed, nextUp] =
    await Promise.all([
      getTrackerData(user.id, tz),
      getSessionsInRange(user.id, rangeFrom, rangeTo),
      getAllTimeDailyTotals(user.id, tz, shiftKey(todayKey, 1)),
      getProgression(user.id, tz, now, user.streakGraceEnabled ?? true),
      getGoalsWithProgress(user.id, tz),
      getGrammarDueCount(user.id, now),
      getKanjiDueCount(user.id, now),
      getActiveTimerView(user.id),
      sumDuration(user.id, dayStart(lastMonday, tz), dayStart(thisMonday, tz)),
      getUserRank(user.id, { from: monthRange.from, to: monthRange.to }),
      getFeed(user.id, { scope: "following", limit: 4 }),
      pickNextUp(user.id),
    ]);

  const pulseFeed =
    followingFeed.items.length >= 2 ? followingFeed : await getFeed(user.id, { scope: "global", limit: 4 });

  const timerEntry = rawTimer?.mediaItemId ? tracker.entries.find((e) => e.mediaItemId === rawTimer.mediaItemId) : undefined;
  const timer =
    rawTimer && rawTimer.mediaItemId
      ? {
          ...rawTimer,
          progressUnit: timerEntry?.progressUnit ?? rawTimer.progressUnit,
        }
      : rawTimer;

  const tintCover =
    (timerEntry && !isAdultCover(timerEntry.coverUrl) ? timerEntry.coverUrl : null) ??
    tracker.recent.find((p) => p.coverUrl && !isAdultCover(p.coverUrl))?.coverUrl ??
    null;
  const tint = tintCover ? await coverTint(tintCover) : null;

  const weekDays = eachDayKey(dayStart(thisMonday, tz), dayStart(shiftKey(thisMonday, 7), tz), tz).map((k) => ({
    key: k,
    seconds: weekDaily.get(k)?.seconds ?? 0,
    current: k === todayKey,
    future: k > todayKey,
  }));
  const weekSec = weekDays.reduce((a, d) => a + d.seconds, 0);
  const todaySec = weekDaily.get(todayKey)?.seconds ?? 0;
  const daysSoFar = weekDays.filter((d) => !d.future).length;
  const weekDelta = lastWeekSec > 0 ? percentDelta(weekSec, lastWeekSec) : null;

  const activeGoals = goals.filter((g) => g.isActive);
  const goal = activeGoals[0];
  const extraGoals = activeGoals.slice(1, 3);
  const hasHistory = progression.activeDays > 0;
  const views = sessions.map(toSessionView);

  const xpToNext = Math.max(0, xpForLevel(progression.overall.level + 1) - progression.overall.xp);
  const calHref = (week: string) => `/dashboard?view=calendar${week === thisMonday ? "" : `&week=${week}`}`;
  const hasRail =
    grammarDue > 0 || kanjiDue > 0 || extraGoals.length > 0 || pulseFeed.items.length > 0 || nextUp !== null;

  return (
    <div className="relative isolate grid gap-6" style={tint ? ({ "--tint": tint } as CSSProperties) : undefined}>
      {tint && <div aria-hidden className="cover-wash pointer-events-none absolute inset-x-0 -top-8 -z-10 h-[34rem]" />}

      {hasHistory && (
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-xs text-muted-foreground">
          <div className="flex flex-wrap items-center gap-3">
            <LevelPill
              info={progression.overall}
              title={`Reading Lv ${progression.reading.level} · Listening Lv ${progression.listening.level}`}
            />
            <div className="flex items-center gap-2">
              <Meter percent={progression.overall.percent} className="w-24 sm:w-32" />
              <span className="tabular-nums">
                {formatDuration(xpToNext * 60)} to Lv {progression.overall.level + 1}
              </span>
            </div>
          </div>
          <div className="flex items-center gap-3">
            {monthRank.rank && monthRank.total >= 3 && (
              <Link
                href="/ranking"
                title={monthRank.gapToNext ? `${formatDuration(monthRank.gapToNext)} behind #${monthRank.rank - 1}` : undefined}
                className="hover:text-foreground"
              >
                <span className="font-medium text-foreground">#{monthRank.rank}</span> this month
              </Link>
            )}
            {user.username && (
              <Link href={`/u/${user.username}`} className="hover:text-foreground">
                @{user.username}
              </Link>
            )}
          </div>
        </div>
      )}

      <SectionBoundary name="entry-bar">
        <EntryBar data={tracker} timer={timer} />
      </SectionBoundary>

      {hasHistory && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatTile
            label="Today"
            value={formatDuration(todaySec)}
            hint={
              progression.dailyAverage > 0 ? (
                <span className="block">
                  <Meter percent={Math.min(100, (todaySec / progression.dailyAverage) * 100)} className="mt-1 mb-1.5" />
                  Avg {formatDuration(progression.dailyAverage)}/day
                </span>
              ) : undefined
            }
          />
          <StatTile
            label="This week"
            value={formatDuration(weekSec)}
            hint={
              weekDelta != null ? (
                <span className="block truncate">
                  <span className={weekDelta > 0 ? "font-medium text-success" : weekDelta < 0 ? "font-medium text-danger" : ""}>
                    {weekDelta > 0 ? "▲ +" : weekDelta < 0 ? "▼ −" : ""}
                    {Math.abs(weekDelta)}%
                  </span>{" "}
                  vs last week
                </span>
              ) : daysSoFar > 0 ? (
                `${formatDuration(weekSec / daysSoFar)} a day so far`
              ) : undefined
            }
            trend={<WeekSpark days={weekDays} label="Time per day this week" />}
          />
          <StatTile
            label="Streak"
            value={pluralize(progression.currentStreak, "day")}
            trend={<StreakDots days={weekDays} />}
            hint={
              progression.currentStreak > 0 && todaySec === 0
                ? "Log today to keep it going"
                : `Longest ${pluralize(progression.longestStreak, "day")}`
            }
          />
          {goal ? (
            <Link href="/goals" className="group min-w-0">
              <StatTile
                className="h-full transition-colors group-hover:border-line-strong"
                label={goal.title}
                value={`${Math.floor(goal.percent)}%`}
                hint={
                  <span className="block">
                    <Meter percent={goal.percent} className="mt-1 mb-1.5" />
                    {goal.daysLeft > 0 ? `${goal.daysLeft} day${goal.daysLeft === 1 ? "" : "s"} left` : "Ends today"}
                  </span>
                }
              />
            </Link>
          ) : (
            <StatTile
              label="All time"
              value={formatDuration(progression.totals.total)}
              hint={`${pluralize(progression.activeDays, "active day")}`}
            />
          )}
        </div>
      )}

      {(hasHistory || tracker.recent.length > 0) && (
        <SectionBoundary name="continue-shelf">
          <ContinueShelf picks={tracker.recent} timer={timer} />
        </SectionBoundary>
      )}

      <div className={cn("grid gap-8", hasRail && "xl:grid-cols-[minmax(0,1fr)_310px] xl:items-start")}>
        <div className="grid min-w-0 gap-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            {view === "calendar" ? (
              <div className="flex items-center gap-1">
                <Link
                  href={calHref(shiftKey(calWeek, -7))}
                  aria-label="Previous week"
                  className="flex size-8 items-center justify-center rounded-md border border-border bg-surface hover:bg-muted"
                >
                  <ChevronLeft className="size-4" />
                </Link>
                <Link
                  href={calHref(shiftKey(calWeek, 7))}
                  aria-label="Next week"
                  aria-disabled={calWeek >= thisMonday}
                  className={cn(
                    "flex size-8 items-center justify-center rounded-md border border-border bg-surface hover:bg-muted",
                    calWeek >= thisMonday && "pointer-events-none opacity-40",
                  )}
                >
                  <ChevronRight className="size-4" />
                </Link>
                <h2 className="ml-2 text-sm font-semibold">
                  {calWeek === thisMonday
                    ? "This week"
                    : calWeek === shiftKey(thisMonday, -7)
                      ? "Last week"
                      : formatKeyRange(calWeek, shiftKey(calWeek, 6), todayKey)}
                </h2>
                {calWeek !== thisMonday && (
                  <Link href={calHref(thisMonday)} className="ml-2 text-xs text-muted-foreground hover:text-foreground">
                    Back to today
                  </Link>
                )}
              </div>
            ) : (
              <h2 className="text-sm font-semibold">Time entries</h2>
            )}
            <div role="tablist" aria-label="View" className="flex rounded-md bg-muted p-0.5">
              {(
                [
                  ["list", List, "List", "/dashboard"],
                  ["calendar", CalendarDays, "Calendar", "/dashboard?view=calendar"],
                ] as const
              ).map(([v, Icon, label, href]) => (
                <Link
                  key={v}
                  href={href}
                  role="tab"
                  aria-selected={view === v}
                  className={cn(
                    "inline-flex h-7 items-center gap-1.5 rounded-[5px] px-2.5 text-xs font-medium transition-colors",
                    view === v ? "bg-surface text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <Icon className="size-3.5" /> {label}
                </Link>
              ))}
            </div>
          </div>

          {view === "calendar" ? (
            <SectionBoundary name="week-calendar">
              <WeekCalendar sessions={views} weekStart={calWeek} todayKey={todayKey} tz={tz} entries={tracker.entries} />
            </SectionBoundary>
          ) : (
            <div className="grid gap-4">
              <SectionBoundary name="entry-list">
                <EntryList
                  sessions={views}
                  entries={tracker.entries}
                  tz={tz}
                  todayKey={todayKey}
                  empty={<EmptyEntries hasHistory={hasHistory} />}
                />
              </SectionBoundary>
              {hasHistory && (
                <Link href="/log?range=month" className="justify-self-center text-sm text-muted-foreground hover:text-foreground">
                  Older entries: Reports → Detailed
                </Link>
              )}
            </div>
          )}

          {hasHistory && <DashboardTip />}
        </div>

        {hasRail && (
          <aside className="grid gap-6 xl:sticky xl:top-6">
            {(grammarDue > 0 || kanjiDue > 0) && (
              <div className="grid gap-2.5 rounded-xl border border-border bg-surface p-4 shadow-xs dark:shadow-none">
                <p className="text-xs font-medium text-muted-foreground">Reviews due</p>
                <div className="flex flex-wrap gap-2">
                  {grammarDue > 0 && (
                    <Link
                      href="/grammar/review"
                      className="inline-flex h-8 items-center rounded-md bg-primary px-3 text-xs font-medium text-primary-foreground hover:bg-accent-hover"
                    >
                      {pluralize(grammarDue, "grammar point")}
                    </Link>
                  )}
                  {kanjiDue > 0 && (
                    <Link
                      href="/kanji/review"
                      className="inline-flex h-8 items-center rounded-md border border-border bg-surface-2 px-3 text-xs font-medium text-foreground hover:border-line-strong"
                    >
                      {pluralize(kanjiDue, "kanji", "kanji")}
                    </Link>
                  )}
                </div>
              </div>
            )}

            {extraGoals.length > 0 && (
              <Panel plain title="Active goals" action={<PanelLink href="/goals">All</PanelLink>}>
                <ul className="grid gap-3">
                  {extraGoals.map((g) => (
                    <li key={g.id}>
                      <Link href="/goals" className="group block">
                        <div className="flex items-baseline justify-between gap-2 text-xs">
                          <span className="truncate font-medium group-hover:text-primary">{g.title}</span>
                          <span className="shrink-0 text-dim tabular-nums">{Math.floor(g.percent)}%</span>
                        </div>
                        <Meter percent={g.percent} className="mt-1.5" />
                      </Link>
                    </li>
                  ))}
                </ul>
              </Panel>
            )}

            {pulseFeed.items.length > 0 && (
              <Panel plain title="Community pulse" action={<PanelLink href="/community">All</PanelLink>}>
                <ul className="grid gap-3">
                  {pulseFeed.items.slice(0, 4).map((item) => {
                    const what = item.title ?? item.label ?? MEDIA_TYPE_META[item.mediaType].label;
                    return (
                      <li key={item.sessionId} className="flex items-start gap-2.5 text-xs">
                        <Link href={`/u/${item.username}`} className="mt-0.5 shrink-0">
                          <Avatar name={item.name} image={item.image} size="xs" />
                        </Link>
                        <div className="min-w-0 flex-1">
                          <p className="truncate">
                            <Link href={`/u/${item.username}`} className="font-medium hover:underline">
                              {item.name}
                            </Link>{" "}
                            <span className="text-muted-foreground">· {formatDuration(item.durationSeconds)}</span>
                          </p>
                          <div className="mt-0.5 flex items-center justify-between gap-2">
                            {item.mediaItemId ? (
                              <Link
                                href={mediaPath({ id: item.mediaItemId, slug: item.mediaSlug })}
                                className="truncate text-muted-foreground hover:text-foreground hover:underline"
                              >
                                {what}
                              </Link>
                            ) : (
                              <span className="truncate text-muted-foreground">{what}</span>
                            )}
                            <KudosButton
                              sessionId={item.sessionId}
                              initialCount={item.kudos}
                              initialGiven={item.kudosByViewer}
                              disabled={item.userId === user.id}
                            />
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </Panel>
            )}

            {nextUp && (
              <Panel plain title="Up next for you" action={<PanelLink href="/discover">Discover</PanelLink>}>
                <div className="max-w-[168px]">
                  <DiscoverTile
                    item={nextUp.result}
                    meta={nextUp.difficulty != null ? `Difficulty ${nextUp.difficulty.toFixed(1)}/5` : undefined}
                    sizes="168px"
                    className="w-[152px]"
                  />
                </div>
              </Panel>
            )}
          </aside>
        )}
      </div>
    </div>
  );
}

function EmptyEntries({ hasHistory }: { hasHistory: boolean }) {
  if (!hasHistory) return <OnboardingCard />;
  return (
    <div className="rounded-xl border border-dashed border-line-strong px-6 py-12 text-center">
      <p className="text-h3 font-semibold">Nothing in the last two weeks</p>
      <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">
        Type what you&apos;re watching, reading or listening to in the bar above and press ▶ to time it. Already done? Switch the bar to{" "}
        <span className="font-medium text-foreground">Manual</span> and add how long you spent. Anything in Japanese counts.
      </p>
      <p className="mt-4 text-xs text-muted-foreground">
        Tip: press <kbd className="rounded border border-border px-1 font-sans">N</kbd> on any page to track time.
      </p>
    </div>
  );
}
