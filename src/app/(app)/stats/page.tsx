import Link from "next/link";
import { Suspense } from "react";
import { subDays, subMonths } from "date-fns";
import { dayKey, presetRange } from "@/lib/dates";
import { formatCompact, formatDate, formatDuration, formatMonthYear, formatNumber, pluralize } from "@/lib/format";
import { getGrammarHeatmap, getGrammarProgress } from "@/lib/grammar-queries";
import { getKanjiProgress } from "@/lib/kanji-queries";
import { MEDIA_TYPE_META, unitLabel } from "@/lib/media";
import type { Unit } from "@/db/schema";
import { CATEGORY_META, categoryOf, parseCategory, typeColor, typesInCategory } from "@/lib/categories";
import { getGroupTotals, getProgression, sumDurationForTypes } from "@/lib/progression-queries";
import { getHeatmapActivity, getLibrary, getLifetimeStats, getSessionsInRange, sumDuration } from "@/lib/queries";
import { formatKeyRange, previousRange, resolveRange } from "@/lib/range-params";
import { buildPeriodTitles } from "@/lib/period-titles";
import { buildReport, percentDelta } from "@/lib/report";
import {
  buildCompletionSummary,
  buildDifficultyInsights,
  buildPaceInsights,
  buildReadingInsights,
  type InsightSession,
} from "@/lib/report-insights";
import { requireUser } from "@/lib/session";
import { jitenOf } from "@/lib/titles";
import { cn } from "@/lib/utils";
import { Panel } from "@/components/layout/panel";
import { GrammarActivity } from "@/components/grammar/grammar-activity";
import { MonthCompare } from "@/components/progression/month-compare";
import { Breakdown } from "@/components/reports/breakdown";
import { DifficultyProfile } from "@/components/reports/difficulty-profile";
import { Distribution } from "@/components/reports/distribution";
import { PeriodTitles } from "@/components/reports/period-titles";
import { RangeBar } from "@/components/reports/range-bar";
import { ReadingSpeedChart } from "@/components/reports/reading-speed-chart";
import { SessionDepth } from "@/components/reports/session-depth";
import { CategoryLegend, StackedBars } from "@/components/reports/stacked-bars";
import { StatTile } from "@/components/reports/stat-tile";
import { ActivityHeatmap } from "@/components/stats/activity-heatmap";
import { AnkiConnectCard } from "@/components/anki/anki-connect-card";
import { Progress } from "@/components/ui/progress";

export const metadata = { title: "Reports" };

// Literal class names, so Tailwind generates them.
const HIGHLIGHT_COLS = ["", "lg:grid-cols-1", "lg:grid-cols-2", "lg:grid-cols-3", "lg:grid-cols-4", "lg:grid-cols-5", "lg:grid-cols-6"];
const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const WEEKDAY_NAMES = ["Mondays", "Tuesdays", "Wednesdays", "Thursdays", "Fridays", "Saturdays", "Sundays"];
const hh = (h: number) => `${String(h).padStart(2, "0")}:00`;

function str(v: string | string[] | undefined) {
  return Array.isArray(v) ? v[0] : v;
}

/**
 * Reports → Summary, after Toggl's: one filter row, the headline numbers, time per
 * period stacked by category, where the time went, and when you immerse. The all-time
 * pieces (heatmap, month vs last, grammar) follow at the bottom.
 */
export default async function ReportsPage(props: PageProps<"/stats">) {
  const user = await requireUser();
  const tz = user.timezone ?? "UTC";
  const sp = await props.searchParams;
  const now = new Date();
  const rangeParams = { range: str(sp.range), from: str(sp.from), to: str(sp.to) };
  const range = resolveRange({ ...rangeParams, offset: str(sp.offset) }, tz, "week", now);
  const category = parseCategory(str(sp.cat));
  const prev = previousRange(range, rangeParams, tz, now);

  const monthRange = presetRange("month", tz, now);
  // Same slice of last month (1st -> now) so the comparison is like-for-like.
  const lastMonthFrom = subMonths(monthRange.from, 1);
  const lastMonthTo = subMonths(now, 1);
  const lastMonthLabel = formatKeyRange(dayKey(lastMonthFrom, tz), dayKey(lastMonthTo, tz), dayKey(now, tz));

  const [
    allSessions,
    prevSeconds,
    lifetime,
    progression,
    heat,
    monthTotals,
    lastMonthTotals,
    grammarHeat,
    grammar,
    rolling30DaySeconds,
    libraryRows,
    kanji,
  ] = await Promise.all([
    getSessionsInRange(user.id, range.from, range.to),
    prev
      ? category
        ? sumDurationForTypes(user.id, prev.from, prev.to, typesInCategory(category))
        : sumDuration(user.id, prev.from, prev.to)
      : Promise.resolve(null),
    getLifetimeStats(user.id),
    getProgression(user.id, tz, now, user.streakGraceEnabled ?? true),
    getHeatmapActivity(user.id, tz, now),
    getGroupTotals(user.id, monthRange.from, monthRange.to),
    getGroupTotals(user.id, lastMonthFrom, lastMonthTo),
    getGrammarHeatmap(user.id, tz, now),
    getGrammarProgress(user.id),
    sumDuration(user.id, subDays(now, 30), now),
    getLibrary(user.id),
    getKanjiProgress(user.id),
  ]);

  const sessions = category ? allSessions.filter((s) => categoryOf(s.mediaType) === category) : allSessions;

  // "All time" starts at epoch; clamp the chart to the first real session.
  // With no sessions at all there is no first one: start at today rather than at the
  // epoch, which would count 20,000 "elapsed" days and chart 56 empty years.
  const chartFrom =
    range.preset === "all" ? (lifetime.firstSession ? new Date(lifetime.firstSession) : presetRange("today", tz, now).from) : range.from;
  const report = buildReport({
    sessions: sessions.map((s) => ({
      startedAt: s.startedAt,
      durationSeconds: s.durationSeconds,
      mediaType: s.mediaType,
      mediaItemId: s.mediaItemId,
      slug: s.mediaItem?.slug ?? null,
      title: s.mediaItem?.title ?? null,
      label: s.label,
      coverUrl: s.mediaItem?.coverUrl ?? null,
      amount: s.amount,
      amountUnit: s.amountUnit,
    })),
    chartFrom,
    chartTo: range.to,
    tz,
    now,
  });

  const [fromKey, lastKey] = [dayKey(range.from, tz), dayKey(new Date(range.to.getTime() - 1), tz)];
  const periodTitles = buildPeriodTitles(
    sessions.map((s) => ({
      durationSeconds: s.durationSeconds,
      mediaType: s.mediaType,
      mediaItemId: s.mediaItemId,
      slug: s.mediaItem?.slug ?? null,
      title: s.mediaItem?.title ?? null,
      label: s.label,
      coverUrl: s.mediaItem?.coverUrl ?? null,
      amount: s.amount,
      amountUnit: s.amountUnit,
      bannerUrl: s.mediaItem?.bannerUrl ?? null,
      metadata: s.mediaItem?.metadata ?? null,
    })),
    new Set(libraryRows.filter((r) => r.status === "finished" && r.finishedAt && r.finishedAt >= fromKey && r.finishedAt <= lastKey).map((r) => r.mediaItemId)),
  );

  const insightSessions: InsightSession[] = sessions.map((s) => {
    const j = s.mediaItem ? jitenOf(s.mediaItem) : null;
    return {
      startedAt: s.startedAt,
      durationSeconds: s.durationSeconds,
      mediaType: s.mediaType,
      mediaItemId: s.mediaItemId,
      slug: s.mediaItem?.slug ?? null,
      title: s.mediaItem?.title ?? null,
      label: s.label,
      amount: s.amount,
      amountUnit: s.amountUnit,
      notes: s.notes,
      jitenDifficulty: j?.difficulty ?? null,
      jitenSpeechSpeed: j?.speechSpeed ?? null,
    };
  });

  const readingInsights = buildReadingInsights({
    sessions: insightSessions,
    buckets: report.buckets,
    bucketing: report.bucketing,
    tz,
  });
  const difficultyInsights = buildDifficultyInsights(insightSessions);
  const paceInsights = buildPaceInsights({
    sessions: insightSessions,
    elapsedDays: report.elapsedDays,
    activeDays: report.activeDays,
    tz,
    lifetimeSeconds: lifetime.seconds,
    rolling30DaySeconds,
    now,
  });
  const currentYear = dayKey(now, tz).slice(0, 4);
  const completions = buildCompletionSummary(
    libraryRows.map((r) => ({ status: r.status, finishedAt: r.finishedAt, mediaType: r.mediaItem.type })),
    currentYear,
  );
  const kanjiBurned = kanji.filter((k) => k.burned).length;
  const kanjiPct = Math.min(100, Math.round((kanji.length / 2136) * 100));

  const perDay = report.elapsedDays > 0 ? report.total / report.elapsedDays : 0;
  const delta = prev && prevSeconds != null ? percentDelta(report.total, prevSeconds) : null;
  const peakHour = report.hours.indexOf(Math.max(...report.hours));
  const peakWeekday = report.weekdays.indexOf(Math.max(...report.weekdays));
  const readingShare = report.total > 0 ? Math.round((report.groups.reading / report.total) * 100) : 0;
  const listeningShare = report.total > 0 ? Math.round((report.groups.listening / report.total) * 100) : 0;
  const highlightCount =
    (report.bestDay ? 1 : 0) +
    (report.longest ? 1 : 0) +
    1 +
    (report.titles[0] ? 1 : 0) +
    (report.charsPerHour ? 1 : 0) +
    Math.min(3, report.amounts.length);
  const highlightColumns = highlightCount <= 6 ? highlightCount : Math.ceil(highlightCount / 2);
  const per = report.bucketing === "day" ? "day" : report.bucketing;

  return (
    <div className="grid gap-6">
      <Suspense>
        <RangeBar
          view="summary"
          preset={range.preset}
          offset={range.offset}
          steppable={range.steppable}
          label={range.label}
          from={range.fromKey}
          to={range.toKey}
          category={category}
        />
      </Suspense>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile
          hero
          label={category ? `${CATEGORY_META[category].label} time` : "Total time"}
          value={formatDuration(report.total)}
          hint={
            prev && prevSeconds ? (
              <>
                {delta != null ? (
                  <span className={delta > 0 ? "font-medium text-success" : delta < 0 ? "font-medium text-danger" : "font-medium"}>
                    {delta > 0 ? "▲ +" : delta < 0 ? "▼ −" : ""}
                    {Math.abs(delta)}%
                  </span>
                ) : (
                  <span className="font-medium">{formatDuration(prevSeconds)}</span>
                )}{" "}
                vs {prev.noun} · {pluralize(report.sessions, "session")}
              </>
            ) : (
              pluralize(report.sessions, "session")
            )
          }
        />
        <StatTile
          label="Per day"
          value={formatDuration(perDay)}
          hint={report.activeDays > 0 ? `${formatDuration(report.total / report.activeDays)} on active days` : "No active days"}
        />
        <StatTile
          label="Active days"
          value={report.elapsedDays > 0 ? `${report.activeDays} / ${report.elapsedDays}` : String(report.activeDays)}
          hint={`Streak ${pluralize(progression.currentStreak, "day")} · best ${progression.longestStreak}`}
        />
        <StatTile
          label="Reading · listening"
          value={
            report.total > 0 ? (
              <>
                {Math.max(readingShare, listeningShare)}%
                <span className="ml-1.5 text-sm font-medium tracking-normal text-muted-foreground">
                  {readingShare > listeningShare ? "reading" : "listening"}
                </span>
              </>
            ) : (
              "—"
            )
          }
          hint={
            report.total > 0 ? (
              <span className="block">
                <ReadListenMeter reading={report.groups.reading} listening={report.groups.listening} />
                {formatDuration(report.groups.reading)} read · {formatDuration(report.groups.listening)} listened
              </span>
            ) : undefined
          }
        />
      </div>

      {/* A single day would be a one-bar chart; its shape is the time-of-day chart below. */}
      {report.buckets.length > 1 && (
        <Panel
          title={`Time per ${per}`}
          description={report.total > 0 ? <CategoryLegend categories={report.categories.map((c) => c.category)} /> : undefined}
        >
          {report.total > 0 ? (
            <StackedBars buckets={report.buckets} />
          ) : (
            <p className="py-16 text-center text-sm text-muted-foreground">Nothing logged in this period.</p>
          )}
        </Panel>
      )}
      {report.total === 0 && report.buckets.length <= 1 && (
        <p className="rounded-xl border border-dashed border-line-strong py-12 text-center text-sm text-muted-foreground">
          Nothing logged on this day.
        </p>
      )}

      {report.total > 0 && (
        <>
          <Panel title="Where the time went">
            <Breakdown total={report.total} categories={report.categories} types={report.types} titles={report.titles} />
          </Panel>

          <section className="grid gap-3">
            <h2 className="section-title">What you watched and read</h2>
            <PeriodTitles sections={periodTitles} />
          </section>

          {/* Side by side, the same height, so neither leaves a hole beside the other. */}
          <div className={report.elapsedDays >= 7 ? "grid gap-6 lg:grid-cols-2" : "grid gap-6"}>
            <Panel title="Time of day" description={`Most active ${hh(peakHour)}–${hh((peakHour + 1) % 24)}`}>
              <Distribution
                values={report.hours}
                labels={report.hours.map((_, h) => String(h))}
                titles={report.hours.map((_, h) => `${hh(h)}–${hh((h + 1) % 24)}`)}
                labelEvery={3}
              />
            </Panel>
            {report.elapsedDays >= 7 && (
              <Panel title="Day of week" description={`Average per day · most on ${WEEKDAY_NAMES[peakWeekday].toLowerCase()}`}>
                <Distribution values={report.weekdays} labels={WEEKDAYS} titles={WEEKDAY_NAMES.map((d) => `average on ${d}`)} />
              </Panel>
            )}
          </div>
          {/* Up to six highlights share one row on desktop; seven or eight make two even
              rows, never one left alone on a second. */}
          <Panel title="Highlights" bodyClassName={cn("grid grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-3", HIGHLIGHT_COLS[highlightColumns])}>
            {report.bestDay && <Highlight label="Best day" value={formatDuration(report.bestDay.seconds)} detail={formatDate(report.bestDay.key)} />}
            {report.longest && (
              <Highlight
                label="Longest session"
                value={formatDuration(report.longest.seconds)}
                detail={`${report.longest.title} · ${formatDate(dayKey(new Date(report.longest.startedAt), tz))}`}
              />
            )}
            <Highlight
              label="Average session"
              value={formatDuration(report.total / Math.max(1, report.sessions))}
              detail={pluralize(report.sessions, "session")}
            />
            {report.titles[0] && <Highlight label="Most time on" value={formatDuration(report.titles[0].seconds)} detail={report.titles[0].title} />}
            {report.charsPerHour && (
              <Highlight label="Reading speed" value={`${formatCompact(report.charsPerHour)}/h`} detail="characters per hour" />
            )}
            {report.amounts.slice(0, 3).map((a) => (
              <Highlight
                key={a.unit}
                label={`${a.unit[0].toUpperCase()}${a.unit.slice(1)}`}
                value={formatCompact(a.amount)}
                detail={amountDetail(a)}
              />
            ))}
          </Panel>

          {(readingInsights.totalCharacters > 0 || readingInsights.byMedium.length > 0) && (
            <Panel
              title="Reading speed & output"
              description={
                readingInsights.deltaPct != null
                  ? `${readingInsights.deltaPct > 0 ? "+" : ""}${readingInsights.deltaPct}% reading pace vs. first half of period`
                  : "Characters & pages per hour across reading sessions"
              }
            >
              <ReadingSpeedChart insights={readingInsights} />
            </Panel>
          )}

          {difficultyInsights.totalTrackedSeconds > 0 && (
            <Panel
              title="Difficulty comfort zone"
              description="Time spent across Jiten.moe linguistic difficulty levels"
            >
              <DifficultyProfile insights={difficultyInsights} />
            </Panel>
          )}
        </>
      )}

      {(report.total > 0 || lifetime.seconds > 0) && (
        <Panel title="Session depth & milestone pace" description="How long you sit per session and when you hit the next milestone">
          <SessionDepth insights={paceInsights} />
        </Panel>
      )}

      <section className="grid gap-3">
        <h2 className="section-title">This month so far</h2>
        <MonthCompare current={monthTotals} previous={lastMonthTotals} previousLabel={lastMonthLabel} />
      </section>

      {completions.finishedTotal > 0 && (
        <Panel
          title="Library completions"
          description={`${pluralize(completions.finishedThisYear, "title")} finished in ${currentYear} · ${pluralize(completions.activeCount, "title")} in progress`}
          action={
            <Link href="/library?status=finished" className="text-xs text-primary underline-offset-4 hover:underline">
              View finished
            </Link>
          }
          bodyClassName="flex flex-wrap items-center gap-x-6 gap-y-3"
        >
          <div>
            <p className="text-xs text-muted-foreground">Total finished</p>
            <p className="mt-0.5 text-xl font-semibold tabular-nums">{formatNumber(completions.finishedTotal)}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {completions.byType.slice(0, 6).map((item) => (
              <span
                key={item.mediaType}
                className="inline-flex items-center gap-1.5 rounded-sm border border-border bg-background/60 px-2.5 py-1 text-xs"
              >
                <span className="size-2 rounded-full" style={{ background: typeColor(item.mediaType) }} aria-hidden />
                <span>{MEDIA_TYPE_META[item.mediaType].label}</span>
                <span className="font-semibold tabular-nums">{item.count}</span>
              </span>
            ))}
          </div>
        </Panel>
      )}

      <div className="grid gap-2">
        <ActivityHeatmap activity={heat} />
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs text-muted-foreground">
          <p>
            {pluralize(progression.activeDays, "active day")} all time · {formatDuration(lifetime.seconds)} in {pluralize(lifetime.count, "session")}
            {lifetime.firstSession && <> · tracking since {formatMonthYear(String(lifetime.firstSession))}</>}
          </p>
          {user.username && lifetime.seconds > 0 && (
            <div className="flex flex-wrap items-center gap-3">
              <a
                href={`/u/${user.username}/report/${dayKey(now, tz).slice(0, 4)}/${dayKey(now, tz).slice(5, 7)}/card.png?download=1`}
                className="text-primary underline-offset-4 hover:underline"
              >
                Monthly card (PNG)
              </a>
              <Link href={`/u/${user.username}/report/${dayKey(now, tz).slice(0, 4)}`} className="text-primary underline-offset-4 hover:underline">
                Yearly report
              </Link>
              <Link href={`/u/${user.username}#embed`} className="text-primary underline-offset-4 hover:underline">
                Shareable stats card
              </Link>
            </div>
          )}
        </div>
      </div>

      {/* Grammar & Kanji reviews are study, not immersion, so none of the time above includes them. */}
      {(grammar.length > 0 || grammarHeat.days.length > 0) && (
        <section className="grid gap-3">
          <h2 className="section-title">Grammar</h2>
          <GrammarActivity activity={grammarHeat} learned={grammar.length} burned={grammar.filter((g) => g.burned).length} />
        </section>
      )}

      {kanji.length > 0 && (
        <Panel
          title="Kanji SRS"
          description="Jōyō kanji progress kept separate from immersion time"
          action={
            <Link href="/kanji" className="text-xs text-primary underline-offset-4 hover:underline">
              Open Kanji SRS
            </Link>
          }
          bodyClassName="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center"
        >
          <div>
            <div className="mb-1.5 flex items-baseline justify-between gap-2 text-xs text-muted-foreground">
              <span>
                <span className="text-base font-semibold text-foreground tabular-nums">{formatNumber(kanji.length)}</span> / 2,136 jōyō
                kanji learned
              </span>
              <span className="tabular-nums">{kanjiPct}%</span>
            </div>
            <Progress value={kanjiPct} />
          </div>
          <p className="text-xs text-muted-foreground tabular-nums">
            <span className="font-medium text-foreground">{formatNumber(kanjiBurned)}</span> burned
          </p>
        </Panel>
      )}

      <section className="grid gap-3">
        <h2 className="section-title">Anki</h2>
        <AnkiConnectCard variant="compact" />
      </section>
    </div>
  );
}

/** "40m per episode", from the sessions that logged that unit; characters already have a reading speed. */
function amountDetail(a: { unit: Unit; amount: number; seconds: number }): string | undefined {
  // The exact count, when the compact figure above it rounds; otherwise it would only repeat it.
  const total = a.amount >= 1000 ? `${formatNumber(a.amount)} ${unitLabel(a.unit, a.amount)}` : undefined;
  if (a.unit === "characters" || a.amount <= 0 || a.seconds <= 0) return total;
  const per = a.seconds / a.amount;
  return `${per < 60 ? `${Math.round(per)}s` : formatDuration(per)} per ${unitLabel(a.unit, 1)}`;
}

/** The reading/listening split as one thin two-colour bar, in the category colours used everywhere. */
function ReadListenMeter({ reading, listening }: { reading: number; listening: number }) {
  const sum = reading + listening;
  if (sum <= 0) return null;
  return (
    <span className="mt-1 mb-1.5 flex h-1.5 w-full gap-0.5 overflow-hidden rounded-full" aria-hidden>
      {reading > 0 && <span className="h-full rounded-full bg-d-reading" style={{ width: `${(reading / sum) * 100}%` }} />}
      {listening > 0 && <span className="h-full rounded-full bg-d-listening" style={{ width: `${(listening / sum) * 100}%` }} />}
    </span>
  );
}

function Highlight({ label, value, detail }: { label: string; value: string; detail?: string }) {
  return (
    <div className="min-w-0">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 text-xl font-semibold tracking-tight">{value}</p>
      {detail && <p className="mt-0.5 truncate text-xs text-muted-foreground">{detail}</p>}
    </div>
  );
}
