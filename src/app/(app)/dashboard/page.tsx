import type { CSSProperties } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { CalendarDays, ChevronLeft, ChevronRight, List } from "lucide-react";
import { isRestrictedCover } from "@/lib/adult-cover";
import { coverTint } from "@/lib/cover-tint";
import { dayKey, dayStart, eachDayKey, presetRange } from "@/lib/dates";
import type { Translate } from "@/lib/i18n";
import { rich } from "@/lib/i18n/rich";
import { getT } from "@/lib/i18n/server";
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
import type { LibraryPick } from "@/components/library/types";
import { KudosButton } from "@/components/community/kudos-button";
import { DiscoverTile } from "@/components/discover/discover-tile";
import { Mascot } from "@/components/layout/mascot";
import { Panel, PanelLink } from "@/components/layout/panel";
import { SectionBoundary } from "@/components/layout/section-boundary";
import { Thumb } from "@/components/media/poster";
import { LevelPill } from "@/components/progression/level-card";
import { Avatar } from "@/components/ranking/avatar";
import { Meter, WeekSpark } from "@/components/reports/stat-tile";
import { toSessionView } from "@/components/sessions/types";
import { ContinueShelf } from "@/components/tracker/continue-shelf";
import { DashboardTip } from "@/components/tracker/dashboard-tip";
import { EntryBar } from "@/components/tracker/entry-bar";
import { EntryList } from "@/components/tracker/entry-list";
import { OnboardingCard } from "@/components/tracker/onboarding-card";
import { StreakDots } from "@/components/tracker/streak-dots";
import { WeekCalendar } from "@/components/tracker/week-calendar";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())("Journal") };
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function shiftKey(key: string, days: number) {
  const d = new Date(`${key}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
function shiftMonths(key: string, months: number) {
  const [y, m, d] = key.split("-").map(Number);
  const out = new Date(Date.UTC(y, m - 1 + months, 1));
  // The 31st of a shorter month lands on its last day.
  out.setUTCDate(Math.min(d, new Date(Date.UTC(out.getUTCFullYear(), out.getUTCMonth() + 1, 0)).getUTCDate()));
  return out.toISOString().slice(0, 10);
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
 * Personal study journal home: editorial date + hanko weekday stamp + perched pixel
 * cat companion over a cover-tinted wash, tracker bar on top, unified hairline telemetry
 * strip, poster-led "Currently immersing" shelf, and an unboxed diary beside a
 * compact companion rail.
 */
export default async function TimerPage(props: PageProps<"/dashboard">) {
  const user = await requireUser();
  const t = await getT();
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
  // Last week up to the same point, as Reports' previousRange does: on Monday this
  // week's one day is compared with last Monday, not with all seven days.
  const lastWeekFrom = dayStart(lastMonday, tz);
  const lastWeekTo = new Date(lastWeekFrom.getTime() + (now.getTime() - dayStart(thisMonday, tz).getTime()));

  const yearAgoKey = shiftMonths(todayKey, -12);
  const monthAgoKey = shiftMonths(todayKey, -1);
  const dayRange = (key: string) => [dayStart(key, tz), dayStart(shiftKey(key, 1), tz)] as const;

  const [tracker, sessions, weekDaily, progression, goals, grammarDue, kanjiDue, rawTimer, lastWeekSec, monthRank, followingFeed, nextUp, yearAgo, monthAgo] = t.titles(
    await Promise.all([
      getTrackerData(user.id, tz),
      getSessionsInRange(user.id, rangeFrom, rangeTo),
      getAllTimeDailyTotals(user.id, tz, shiftKey(todayKey, 1)),
      getProgression(user.id, tz, now, user.streakGraceEnabled ?? true),
      getGoalsWithProgress(user.id, tz),
      getGrammarDueCount(user.id, now),
      getKanjiDueCount(user.id, now),
      getActiveTimerView(user.id),
      sumDuration(user.id, lastWeekFrom, lastWeekTo),
      getUserRank(user.id, { from: monthRange.from, to: monthRange.to }),
      getFeed(user.id, { scope: "following", limit: 4 }),
      pickNextUp(user.id),
      getSessionsInRange(user.id, ...dayRange(yearAgoKey)),
      getSessionsInRange(user.id, ...dayRange(monthAgoKey)),
    ]),
  );
  const memory = onThisDay(yearAgo.length > 0 ? { key: yearAgoKey, sessions: yearAgo, year: true } : { key: monthAgoKey, sessions: monthAgo, year: false });

  const pulseFeed =
    followingFeed.items.length >= 2 ? followingFeed : t.titles(await getFeed(user.id, { scope: "global", limit: 4 }));

  const timerEntry = rawTimer?.mediaItemId ? tracker.entries.find((e) => e.mediaItemId === rawTimer.mediaItemId) : undefined;
  const timer =
    rawTimer && rawTimer.mediaItemId
      ? {
          ...rawTimer,
          progressUnit: timerEntry?.progressUnit ?? rawTimer.progressUnit,
        }
      : rawTimer;

  const tintCover =
    (timerEntry && !isRestrictedCover(timerEntry.coverUrl) ? timerEntry.coverUrl : null) ??
    tracker.ongoing.find((p) => p.coverUrl && !isRestrictedCover(p.coverUrl))?.coverUrl ??
    tracker.recent.find((p) => p.coverUrl && !isRestrictedCover(p.coverUrl))?.coverUrl ??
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
    grammarDue > 0 || kanjiDue > 0 || memory !== null || extraGoals.length > 0 || pulseFeed.items.length > 0 || nextUp !== null;

  const dateLabel = t.day(todayKey);
  // "2時間15分" is wider than "2h 15m": a step smaller on phones, so it isn't cut off.
  const figure = cn("text-2xl font-semibold tracking-tight text-foreground tabular-nums", t.locale === "ja" && "max-sm:text-lg max-sm:leading-8");
  const companionNote = timer
    ? timer.pausedAt
      ? t("Timer paused")
      : t("Immersing now")
    : progression.currentStreak > 0 && todaySec === 0
      ? t("Keep your {n}d streak going", { n: progression.currentStreak })
      : todaySec > 0
        ? t("{time} logged today", { time: t.duration(todaySec) })
        : t("Ready to log");

  return (
    <div className="relative isolate grid gap-6" style={tint ? ({ "--tint": tint } as CSSProperties) : undefined}>
      {tint && <div aria-hidden className="cover-wash pointer-events-none absolute inset-x-0 -top-8 -z-10 h-[34rem]" />}

      {/* Top Study Journal Masthead + Perched Pixel Cat Companion */}
      <div className="grid gap-1">
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
          <div className="grid gap-1.5">
            <h1 className="text-2xl font-semibold tracking-tight text-foreground sm:text-[1.75rem]">
              {dateLabel}
            </h1>

            {hasHistory && (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                <LevelPill
                  info={progression.overall}
                  title={t("Reading Lv {reading} · Listening Lv {listening}", { reading: progression.reading.level, listening: progression.listening.level })}
                />
                <div className="flex items-center gap-2">
                  <Meter percent={progression.overall.percent} className="w-20 sm:w-28" />
                  <span className="tabular-nums">
                    {t("{time} to Lv {level}", { time: t.duration(xpToNext * 60), level: progression.overall.level + 1 })}
                  </span>
                </div>
                {monthRank.rank && monthRank.total >= 3 && (
                  <Link
                    href="/ranking"
                    title={monthRank.gapToNext ? t("{time} behind #{rank}", { time: t.duration(monthRank.gapToNext), rank: monthRank.rank - 1 }) : undefined}
                    className="hover:text-foreground"
                  >
                    {rich(t("<b>#{rank}</b> this month", { rank: monthRank.rank }), { b: (c) => <span className="font-medium text-foreground">{c}</span> })}
                  </Link>
                )}
                {user.username && (
                  <Link href={`/u/${user.username}`} className="hover:text-foreground">
                    @{user.username}
                  </Link>
                )}
              </div>
            )}
          </div>

          <div className="hidden items-end gap-3 sm:flex">
            <span className="mb-2 inline-flex items-center gap-1.5 text-xs text-muted-foreground">
              <span
                className={cn(
                  "size-1.5 rounded-full",
                  timer && !timer.pausedAt ? "animate-pulse bg-primary" : "bg-primary/75",
                )}
              />
              {companionNote}
            </span>
            <Mascot size={80} perched className="-mb-1" />
          </div>
        </div>

        <SectionBoundary name="entry-bar">
          <EntryBar data={tracker} timer={timer} />
        </SectionBoundary>
      </div>

      {/* Unified Editorial Telemetry Strip (replaces 4 SaaS stat cards) */}
      {hasHistory && (
        <div className="grid grid-cols-2 gap-x-6 gap-y-4 border-y border-border/80 py-3.5 lg:grid-cols-4 lg:gap-x-0 lg:divide-x lg:divide-border/70">
          <div className="min-w-0 lg:pr-5">
            <p className="text-xs font-medium text-muted-foreground">{t("Today")}</p>
            <p className={cn("mt-1", figure)}>
              {t.duration(todaySec)}
            </p>
            {progression.dailyAverage > 0 && (
              <div className="mt-1.5">
                <Meter percent={Math.min(100, (todaySec / progression.dailyAverage) * 100)} />
                <p className="mt-1 truncate text-xs text-muted-foreground tabular-nums">
                  {t("Avg {time}/day", { time: t.duration(progression.dailyAverage) })}
                </p>
              </div>
            )}
          </div>

          <div className="min-w-0 lg:px-5">
            <p className="text-xs font-medium text-muted-foreground">{t("This week")}</p>
            <div className="mt-1 flex items-end justify-between gap-2">
              <p className={cn("min-w-0 truncate", figure)}>
                {t.duration(weekSec)}
              </p>
              <WeekSpark days={weekDays} label={t("Time per day this week")} />
            </div>
            {weekDelta != null ? (
              <p className="mt-1 truncate text-xs text-muted-foreground">
                <span className={weekDelta > 0 ? "font-medium text-success" : weekDelta < 0 ? "font-medium text-danger" : ""}>
                  {weekDelta > 0 ? "▲ +" : weekDelta < 0 ? "▼ −" : ""}
                  {Math.abs(weekDelta)}%
                </span>{" "}
                {t("vs last week")}
              </p>
            ) : (
              daysSoFar > 0 && (
                <p className="mt-1 truncate text-xs text-muted-foreground tabular-nums">
                  {t("{time} a day so far", { time: t.duration(weekSec / daysSoFar) })}
                </p>
              )
            )}
          </div>

          <div className="min-w-0 lg:px-5">
            <p className="text-xs font-medium text-muted-foreground">{t("Streak")}</p>
            <div className="mt-1 flex items-end justify-between gap-2">
              <p className={cn("min-w-0 truncate", figure)}>
                {t("{n} day|{n} days", { n: progression.currentStreak })}
              </p>
              <StreakDots days={weekDays} />
            </div>
            <p className="mt-1 truncate text-xs text-muted-foreground">
              {progression.currentStreak > 0 && todaySec === 0
                ? t("Log today to keep it going")
                : t("Longest {n} day|Longest {n} days", { n: progression.longestStreak })}
            </p>
          </div>

          <div className="min-w-0 lg:pl-5">
            {goal ? (
              <Link href="/goals" className="group block min-w-0">
                <p className="truncate text-xs font-medium text-muted-foreground group-hover:text-primary">{goal.title}</p>
                <p className={cn("mt-1", figure)}>
                  {Math.floor(goal.percent)}%
                </p>
                <div className="mt-1.5">
                  <Meter percent={goal.percent} />
                  <p className="mt-1 truncate text-xs text-muted-foreground">
                    {goal.daysLeft > 0 ? t("{n} day left|{n} days left", { n: goal.daysLeft }) : t("Ends today")}
                  </p>
                </div>
              </Link>
            ) : (
              <>
                <p className="text-xs font-medium text-muted-foreground">{t("All time")}</p>
                <p className={cn("mt-1", figure)}>
                  {t.duration(progression.totals.total)}
                </p>
                <p className="mt-1 truncate text-xs text-muted-foreground">
                  {t("{n} active day|{n} active days", { n: progression.activeDays })}
                </p>
              </>
            )}
          </div>
        </div>
      )}

      {tracker.ongoing.length > 0 && (
        <SectionBoundary name="continue-shelf">
          <ContinueShelf picks={tracker.ongoing} timer={timer} />
        </SectionBoundary>
      )}

      <div className={cn("grid gap-8", hasRail && "xl:grid-cols-[minmax(0,1fr)_300px] xl:items-start")}>
        <div className="grid min-w-0 gap-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            {view === "calendar" ? (
              <div className="flex items-center gap-1">
                <Link
                  href={calHref(shiftKey(calWeek, -7))}
                  aria-label={t("Previous week")}
                  className="flex size-8 items-center justify-center rounded-md border border-border bg-surface hover:bg-muted"
                >
                  <ChevronLeft className="size-4" />
                </Link>
                <Link
                  href={calHref(shiftKey(calWeek, 7))}
                  aria-label={t("Next week")}
                  aria-disabled={calWeek >= thisMonday}
                  className={cn(
                    "flex size-8 items-center justify-center rounded-md border border-border bg-surface hover:bg-muted",
                    calWeek >= thisMonday && "pointer-events-none opacity-40",
                  )}
                >
                  <ChevronRight className="size-4" />
                </Link>
                <h2 className="ml-2 text-xl font-semibold">
                  {calWeek === thisMonday
                    ? t("This week")
                    : calWeek === shiftKey(thisMonday, -7)
                      ? t("Last week")
                      : formatKeyRange(calWeek, shiftKey(calWeek, 6), todayKey, t.locale)}
                </h2>
                {calWeek !== thisMonday && (
                  <Link href={calHref(thisMonday)} className="ml-2 text-xs text-muted-foreground hover:text-foreground">
                    {t("Back to today")}
                  </Link>
                )}
              </div>
            ) : (
              <h2 className="text-xl font-semibold tracking-tight text-foreground">{t("Immersion diary")}</h2>
            )}
            <div role="tablist" aria-label={t("View")} className="flex rounded-md bg-muted p-0.5">
              {(
                [
                  ["list", List, t("List"), "/dashboard"],
                  ["calendar", CalendarDays, t("Calendar"), "/dashboard?view=calendar"],
                ] as const
              ).map(([v, Icon, label, href]) => (
                <Link
                  key={v}
                  href={href}
                  role="tab"
                  aria-selected={view === v}
                  className={cn(
                    "inline-flex h-7 items-center gap-1.5 rounded-[4px] px-2.5 text-xs font-medium transition-colors",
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
                  empty={<EmptyEntries hasHistory={hasHistory} entries={tracker.entries} t={t} />}
                />
              </SectionBoundary>
              {hasHistory && (
                <Link href="/log?range=month" className="justify-self-center text-sm font-medium text-primary hover:underline hover:underline-offset-4">
                  {t("Older entries: Reports → Detailed")}
                </Link>
              )}
            </div>
          )}

          {hasHistory && <DashboardTip />}
        </div>

        {hasRail && (
          <aside className="grid divide-y divide-border/70 border-t border-border/70 xl:sticky xl:top-6 xl:border-t-0">
            {(grammarDue > 0 || kanjiDue > 0) && (
              <div className="grid gap-2.5 py-5 first:pt-0">
                <p className="text-xs font-medium text-muted-foreground">{t("Reviews due")}</p>
                <div className="flex flex-wrap gap-2">
                  {grammarDue > 0 && (
                    <Link
                      href="/grammar/review"
                      className="inline-flex h-8 items-center rounded-md bg-primary px-3 text-xs font-medium text-primary-foreground hover:bg-accent-hover"
                    >
                      {t("{n} grammar point|{n} grammar points", { n: grammarDue })}
                    </Link>
                  )}
                  {kanjiDue > 0 && (
                    <Link
                      href="/kanji/review"
                      className="inline-flex h-8 items-center rounded-md border border-line-strong bg-surface px-3 text-xs font-medium text-foreground hover:bg-muted"
                    >
                      {t("{n} kanji", { n: kanjiDue })}
                    </Link>
                  )}
                </div>
              </div>
            )}

            {memory && (
              <div className="py-5 first:pt-0">
                <Panel
                  plain
                  title={memory.year ? t("A year ago today") : t("A month ago today")}
                  action={<span className="text-xs text-muted-foreground tabular-nums">{t.duration(memory.seconds)}</span>}
                >
                  <ul className="grid gap-2.5">
                    {memory.titles.map((m) => {
                      const what = m.title ?? t(MEDIA_TYPE_META[m.mediaType].label);
                      const body = (
                        <>
                          {m.mediaItemId && <Thumb src={m.coverUrl} title={what} size="sm" />}
                          <span className="min-w-0 flex-1 truncate">{what}</span>
                          <span className="shrink-0 text-muted-foreground tabular-nums">{t.duration(m.seconds)}</span>
                        </>
                      );
                      return (
                        <li key={m.key}>
                          {m.mediaItemId ? (
                            <Link href={mediaPath({ id: m.mediaItemId, slug: m.slug })} className="flex items-center gap-2.5 text-xs hover:text-primary">
                              {body}
                            </Link>
                          ) : (
                            <div className="flex items-center gap-2.5 text-xs">{body}</div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </Panel>
              </div>
            )}

            {extraGoals.length > 0 && (
              <div className="py-5 first:pt-0">
                <Panel plain title={t("Active goals")} action={<PanelLink href="/goals">{t("link::All")}</PanelLink>}>
                  <ul className="grid gap-3">
                    {extraGoals.map((g) => (
                      <li key={g.id}>
                        <Link href="/goals" className="group block">
                          <div className="flex items-baseline justify-between gap-2 text-xs">
                            <span className="truncate font-medium group-hover:text-primary">{g.title}</span>
                            <span className="shrink-0 text-muted-foreground tabular-nums">{Math.floor(g.percent)}%</span>
                          </div>
                          <Meter percent={g.percent} className="mt-1.5" />
                        </Link>
                      </li>
                    ))}
                  </ul>
                </Panel>
              </div>
            )}

            {pulseFeed.items.length > 0 && (
              <div className="py-5 first:pt-0">
                <Panel plain title={t("Community activity")} action={<PanelLink href="/community">{t("link::All")}</PanelLink>}>
                  <ul className="grid gap-3.5">
                    {pulseFeed.items.slice(0, 4).map((item) => {
                      const what = item.title ?? item.label ?? t(MEDIA_TYPE_META[item.mediaType].label);
                      return (
                        <li key={item.sessionId} className="flex items-start gap-2.5 text-xs">
                          {item.coverUrl && item.mediaItemId ? (
                            <Link href={mediaPath({ id: item.mediaItemId, slug: item.mediaSlug })} className="shrink-0">
                              <Thumb src={item.coverUrl} title={what} size="sm" />
                            </Link>
                          ) : (
                            <Link href={`/u/${item.username}`} className="mt-0.5 shrink-0">
                              <Avatar name={item.name} image={item.image} size="xs" />
                            </Link>
                          )}
                          <div className="min-w-0 flex-1">
                            <p className="truncate">
                              <Link href={`/u/${item.username}`} className="font-medium text-foreground hover:underline">
                                {item.name}
                              </Link>{" "}
                              <span className="text-muted-foreground tabular-nums">· {t.duration(item.durationSeconds)}</span>
                            </p>
                            <div className="mt-0.5 flex items-center justify-between gap-2">
                              {item.mediaItemId ? (
                                <Link
                                  href={mediaPath({ id: item.mediaItemId, slug: item.mediaSlug })}
                                  className="truncate text-muted-foreground hover:text-primary hover:underline"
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
              </div>
            )}

            {nextUp && (
              <div className="py-5 first:pt-0">
                <Panel plain title={t("Up next at your level")} action={<PanelLink href="/discover">{t("Discover")}</PanelLink>}>
                  <div className="max-w-[168px]">
                    <DiscoverTile
                      item={nextUp.result}
                      meta={nextUp.difficulty != null ? t("Difficulty {value}/5", { value: nextUp.difficulty.toFixed(1) }) : undefined}
                      sizes="168px"
                      className="w-[152px]"
                    />
                  </div>
                </Panel>
              </div>
            )}
          </aside>
        )}
      </div>
    </div>
  );
}

function EmptyEntries({ hasHistory, entries, t }: { hasHistory: boolean; entries: LibraryPick[]; t: Translate }) {
  if (!hasHistory) return <OnboardingCard entries={entries} />;
  return (
    <div className="flex flex-col items-center border-y border-border px-6 py-10 text-center">
      <Mascot size={80} />
      <p className="mt-3 text-lg font-semibold text-foreground">{t("Nothing logged in the last two weeks")}</p>
      <p className="mx-auto mt-1.5 max-w-md text-sm text-muted-foreground">
        {rich(t("Type what you're watching, reading or listening to in the bar above and press ▶ to time it. Already done? Switch to <b>Manual</b> and add how long you spent."), {
          b: (c) => <span className="font-medium text-foreground">{c}</span>,
        })}
      </p>
      <p className="mt-3 text-xs text-muted-foreground">
        {rich(t("Tip: press <k>N</k> on any page to track time."), { k: (c) => <kbd className="rounded border border-border px-1 font-sans">{c}</kbd> })}
      </p>
    </div>
  );
}

type MemorySession = Awaited<ReturnType<typeof getSessionsInRange>>[number];

/** What a past day held, by title, longest first: the rail's "a year ago today". */
function onThisDay({ key, sessions, year }: { key: string; sessions: MemorySession[]; year: boolean }) {
  if (sessions.length === 0) return null;
  const byTitle = new Map<string, { key: string; mediaItemId: string | null; slug: string | null; title: string | null; coverUrl: string | null; mediaType: MemorySession["mediaType"]; seconds: number }>();
  for (const s of sessions) {
    const k = s.mediaItemId ?? `label:${s.mediaType}:${(s.label ?? "").toLowerCase()}`;
    const row = byTitle.get(k) ?? {
      key: k,
      mediaItemId: s.mediaItemId,
      slug: s.mediaItem?.slug ?? null,
      title: s.mediaItem?.title ?? s.label,
      // Adult covers stay off the journal's rail, as they do on its tint.
      coverUrl: s.mediaItem?.coverUrl && !isRestrictedCover(s.mediaItem.coverUrl) ? s.mediaItem.coverUrl : null,
      mediaType: s.mediaType,
      seconds: 0,
    };
    row.seconds += s.durationSeconds;
    byTitle.set(k, row);
  }
  const titles = [...byTitle.values()].sort((a, b) => b.seconds - a.seconds);
  return { key, year, seconds: titles.reduce((a, r) => a + r.seconds, 0), titles: titles.slice(0, 3) };
}
