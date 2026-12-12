import Link from "next/link";
import { CalendarDays, ChevronLeft, ChevronRight, List } from "lucide-react";
import { dayKey, dayStart, eachDayKey } from "@/lib/dates";
import { formatDuration, pluralize } from "@/lib/format";
import { getGrammarDueCount } from "@/lib/grammar-queries";
import { getKanjiDueCount } from "@/lib/kanji-queries";
import { getProgression } from "@/lib/progression-queries";
import { getAllTimeDailyTotals, getGoalsWithProgress, getSessionsInRange } from "@/lib/queries";
import { formatKeyRange } from "@/lib/range-params";
import { requireUser } from "@/lib/session";
import { getTrackerData } from "@/lib/tracker-data";
import { getActiveTimerView } from "@/lib/view-models";
import { cn } from "@/lib/utils";
import { Meter, StatTile, WeekSpark } from "@/components/reports/stat-tile";
import { toSessionView } from "@/components/sessions/types";
import { SectionBoundary } from "@/components/layout/section-boundary";
import { RecentStarts } from "@/components/tracker/recent-starts";
import { DashboardTip } from "@/components/tracker/dashboard-tip";
import { EntryBar } from "@/components/tracker/entry-bar";
import { EntryList } from "@/components/tracker/entry-list";
import { OnboardingCard } from "@/components/tracker/onboarding-card";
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

/**
 * Home is the timer, the way Toggl's is: the entry bar on top, a strip of numbers for
 * today and this week, then the time entries themselves — as a list, or as a week
 * calendar. Everything that isn't tracking (charts, heatmap, social) lives on its own
 * page in the sidebar.
 */
export default async function TimerPage(props: PageProps<"/dashboard">) {
  const user = await requireUser();
  const tz = user.timezone ?? "UTC";
  const sp = await props.searchParams;
  const now = new Date();
  const todayKey = dayKey(now, tz);
  const thisMonday = mondayOf(todayKey);

  const view = sp.view === "calendar" ? "calendar" : "list";
  const weekParam = typeof sp.week === "string" && DATE_RE.test(sp.week) ? mondayOf(sp.week) : thisMonday;
  const calWeek = weekParam > thisMonday ? thisMonday : weekParam;

  // The list shows this week and last; the calendar its own week.
  const listFrom = dayStart(shiftKey(thisMonday, -7), tz);
  const rangeFrom = view === "calendar" ? dayStart(calWeek, tz) : listFrom;
  const rangeTo = view === "calendar" ? dayStart(shiftKey(calWeek, 7), tz) : dayStart(shiftKey(todayKey, 1), tz);

  const [tracker, sessions, weekDaily, progression, goals, grammarDue, kanjiDue, rawTimer] = await Promise.all([
    getTrackerData(user.id, tz),
    getSessionsInRange(user.id, rangeFrom, rangeTo),
    getAllTimeDailyTotals(user.id, tz, shiftKey(todayKey, 1)),
    getProgression(user.id, tz, now, user.streakGraceEnabled ?? true),
    getGoalsWithProgress(user.id, tz),
    getGrammarDueCount(user.id, now),
    getKanjiDueCount(user.id, now),
    getActiveTimerView(user.id),
  ]);
  const timer =
    rawTimer && rawTimer.mediaItemId
      ? {
          ...rawTimer,
          progressUnit: tracker.entries.find((e) => e.mediaItemId === rawTimer.mediaItemId)?.progressUnit ?? rawTimer.progressUnit,
        }
      : rawTimer;

  const weekDays = eachDayKey(dayStart(thisMonday, tz), dayStart(shiftKey(thisMonday, 7), tz), tz).map((k) => ({
    key: k,
    seconds: weekDaily.get(k)?.seconds ?? 0,
    current: k === todayKey,
    future: k > todayKey,
  }));
  const weekSec = weekDays.reduce((a, d) => a + d.seconds, 0);
  const todaySec = weekDaily.get(todayKey)?.seconds ?? 0;
  const daysSoFar = weekDays.filter((d) => !d.future).length;
  const goal = goals.find((g) => g.isActive);
  const hasHistory = progression.activeDays > 0;
  const views = sessions.map(toSessionView);

  const calHref = (week: string) => `/dashboard?view=calendar${week === thisMonday ? "" : `&week=${week}`}`;

  return (
    <div className="grid gap-6">
      <SectionBoundary name="entry-bar">
        <EntryBar data={tracker} timer={timer} />
      </SectionBoundary>

      {hasHistory && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatTile
            label="Today"
            value={formatDuration(todaySec)}
            hint={progression.dailyAverage > 0 ? `Daily average ${formatDuration(progression.dailyAverage)}` : undefined}
          />
          <StatTile
            label="This week"
            value={formatDuration(weekSec)}
            hint={daysSoFar > 0 ? `${formatDuration(weekSec / daysSoFar)} a day so far` : undefined}
            trend={<WeekSpark days={weekDays} label="Time per day this week" />}
          />
          <StatTile
            label="Streak"
            value={pluralize(progression.currentStreak, "day")}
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
            <StatTile label="All time" value={formatDuration(progression.totals.total)} hint={`${pluralize(progression.activeDays, "active day")}`} />
          )}
        </div>
      )}

      {hasHistory && (
        <SectionBoundary name="recent-starts">
          <RecentStarts picks={tracker.recent} timer={timer} />
        </SectionBoundary>
      )}

      {hasHistory && <DashboardTip />}

      {(grammarDue > 0 || kanjiDue > 0) && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-border bg-surface px-4 py-3 text-sm shadow-xs dark:shadow-none">
          <span className="text-muted-foreground">Reviews due</span>
          {grammarDue > 0 && (
            <Link href="/grammar/review" className="font-medium text-primary underline-offset-4 hover:underline">
              {pluralize(grammarDue, "grammar point")}
            </Link>
          )}
          {kanjiDue > 0 && (
            <Link href="/kanji/review" className="font-medium text-primary underline-offset-4 hover:underline">
              {pluralize(kanjiDue, "kanji", "kanji")}
            </Link>
          )}
        </div>
      )}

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
              {calWeek === thisMonday ? "This week" : calWeek === shiftKey(thisMonday, -7) ? "Last week" : formatKeyRange(calWeek, shiftKey(calWeek, 6), todayKey)}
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
