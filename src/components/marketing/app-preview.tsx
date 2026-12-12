"use client";

import {
  BookOpen,
  Brush,
  CalendarDays,
  ChartColumnBig,
  Compass,
  Languages,
  Library,
  List,
  MoreHorizontal,
  Pause,
  Play,
  Square,
  Target,
  Timer,
  Trophy,
  Users,
} from "lucide-react";
import type { MediaType } from "@/db/schema";
import { formatClock, formatDuration } from "@/lib/format";
import { MEDIA_TYPE_META } from "@/lib/media";
import { cn } from "@/lib/utils";
import { Wordmark } from "@/components/layout/mark";
import { Meter, StatTile, WeekSpark } from "@/components/reports/stat-tile";
import { useElapsed } from "@/components/timer/use-elapsed";
import { TypeDot } from "@/components/tracker/type-menu";
import type { LandingDemo, DemoEntry } from "@/lib/marketing-preview";

const NAV = [
  { label: "Track", links: [{ icon: Timer, label: "Timer", on: true }, { icon: ChartColumnBig, label: "Reports" }, { icon: Target, label: "Goals" }] },
  { label: "Media", links: [{ icon: Library, label: "Library" }, { icon: Compass, label: "Discover" }] },
  { label: "Study", links: [{ icon: Languages, label: "Grammar" }, { icon: Brush, label: "Kanji" }, { icon: BookOpen, label: "Learning guide" }] },
  { label: "Community", links: [{ icon: Users, label: "Activity" }, { icon: Trophy, label: "Ranking" }] },
];

/**
 * The Timer page, as a picture: the same sidebar, tracker bar, tiles and entry cards as
 * the real app (src/app/(app)/dashboard), drawn from sample data with no actions behind
 * any of it. It follows the visitor's theme, like the app does; only the clock is live.
 */
export function AppPreview({ demo }: { demo: LandingDemo }) {
  const elapsed = useElapsed({ startedAt: demo.timer.startedAt, pausedAt: null, pausedSeconds: 0 });
  const weekSeconds = demo.week.reduce((a, d) => a + d.seconds, 0);
  const todaySeconds = demo.week.find((d) => d.current)?.seconds ?? 0;

  return (
    <div className="grid min-h-[640px] grid-cols-[224px_minmax(0,1fr)] text-left">
      <aside className="dark flex flex-col bg-[var(--shell-sidebar)] px-3 pt-4 pb-3 text-foreground">
        <div className="px-2 pb-4">
          <Wordmark markSize={16} textClassName="text-[14px] font-semibold" />
        </div>
        <div className="rounded-lg border border-primary/40 bg-primary/10 p-2.5">
          <p className="flex items-center gap-2 font-mono text-lg font-medium tabular-nums">
            <span className="size-2 animate-pulse rounded-full bg-primary" />
            {formatClock(elapsed)}
          </p>
          <p className="mt-0.5 truncate text-[11px] text-muted-foreground">{demo.timer.title}</p>
          <div className="mt-2 grid grid-cols-2 gap-1.5 text-[11px] font-medium">
            <span className="flex h-6 items-center justify-center gap-1 rounded-md bg-white/10">
              <Pause className="size-3" /> Pause
            </span>
            <span className="flex h-6 items-center justify-center gap-1 rounded-md bg-primary text-primary-foreground">
              <Square className="size-2.5 fill-current" /> Stop
            </span>
          </div>
        </div>
        {NAV.map((s) => (
          <div key={s.label} className="mt-4">
            <p className="px-2.5 pb-1 text-[10px] font-medium tracking-wide text-muted-foreground/80 uppercase">{s.label}</p>
            {s.links.map((l) => (
              <div
                key={l.label}
                className={cn(
                  "flex h-7 items-center gap-2.5 rounded-md px-2.5 text-[12.5px]",
                  "on" in l && l.on ? "bg-white/10 font-medium text-white" : "text-muted-foreground",
                )}
              >
                <l.icon className={cn("size-3.5", "on" in l && l.on && "text-primary")} />
                {l.label}
              </div>
            ))}
          </div>
        ))}
        <div className="mt-auto flex items-center gap-2 border-t border-white/10 px-1 pt-3">
          <span className="flex size-7 items-center justify-center rounded-full bg-white/10 text-[11px] font-medium">MA</span>
          <span className="min-w-0">
            <span className="block truncate text-[12px] font-medium">Mika Aoyama</span>
            <span className="block text-[10px] text-muted-foreground">@mika</span>
          </span>
        </div>
      </aside>

      <div className="grid content-start gap-5 bg-background p-7">
        {/* The tracker bar, running. */}
        <div className="flex items-center gap-4 rounded-xl border border-primary/50 bg-surface py-2 pr-2 pl-5 shadow-xs dark:shadow-none">
          <span className="relative flex size-2.5">
            <span className="absolute inline-flex size-full animate-ping rounded-full bg-primary opacity-60" />
            <span className="relative inline-flex size-2.5 rounded-full bg-primary" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[15px] font-semibold">{demo.timer.title}</p>
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <TypeDot type={demo.timer.mediaType} />
              {MEDIA_TYPE_META[demo.timer.mediaType].label}
            </p>
          </div>
          <span className="font-mono text-2xl font-medium tabular-nums">{formatClock(elapsed)}</span>
          <span className="flex size-10 items-center justify-center rounded-full border border-border bg-surface">
            <Pause className="size-4" />
          </span>
          <span className="flex size-11 items-center justify-center rounded-full bg-primary text-primary-foreground">
            <Square className="size-4 fill-current" />
          </span>
          <MoreHorizontal className="mr-2 size-4 text-muted-foreground" />
        </div>

        <div className="grid grid-cols-4 gap-3">
          <StatTile label="Today" value={formatDuration(todaySeconds + elapsed)} hint="Daily average 2h 41m" />
          <StatTile
            label="This week"
            value={formatDuration(weekSeconds + elapsed)}
            hint="2h 58m a day so far"
            trend={<WeekSpark days={demo.week} label="Time per day this week" />}
          />
          <StatTile label="Streak" value="47 days" hint="Longest 61 days" />
          <StatTile
            label="1,000 hours in 2026"
            value="81%"
            hint={
              <span className="block">
                <Meter percent={81} className="mt-1 mb-1.5" />
                47 days left
              </span>
            }
          />
        </div>

        <div className="flex items-center justify-between">
          <p className="text-sm font-semibold">Time entries</p>
          <div className="flex rounded-md bg-muted p-0.5 text-xs font-medium">
            <span className="inline-flex h-7 items-center gap-1.5 rounded-[5px] bg-surface px-2.5 shadow-xs">
              <List className="size-3.5" /> List
            </span>
            <span className="inline-flex h-7 items-center gap-1.5 px-2.5 text-muted-foreground">
              <CalendarDays className="size-3.5" /> Calendar
            </span>
          </div>
        </div>

        {demo.days.map((d) => (
          <div key={d.label} className="overflow-hidden rounded-xl border border-border bg-surface shadow-xs dark:shadow-none">
            <div className="flex items-center justify-between border-b border-border bg-surface-2/50 px-4 py-2.5">
              <span className="text-sm font-medium">{d.label}</span>
              <span className="text-sm font-semibold tabular-nums">{formatDuration(d.seconds)}</span>
            </div>
            {d.entries.slice(0, 3).map((e) => (
              <EntryRow key={e.id} e={e} />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

export function EntryRow({ e, compact = false }: { e: DemoEntry; compact?: boolean }) {
  return (
    <div className="flex min-h-14 items-center gap-3 border-b border-border px-4 py-2 last:border-0">
      <CoverOrDot src={e.coverUrl} type={e.mediaType} />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{e.title}</p>
        <p className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
          <TypeDot type={e.mediaType} />
          {MEDIA_TYPE_META[e.mediaType].label}
          {e.amount && <> · {e.amount}</>}
        </p>
      </div>
      {!compact && <span className="text-xs text-muted-foreground tabular-nums">{e.range}</span>}
      <span className="w-16 text-right text-sm font-semibold tabular-nums">{formatDuration(e.seconds)}</span>
      {!compact && <Play className="size-3.5 fill-current text-muted-foreground" />}
    </div>
  );
}

function CoverOrDot({ src, type }: { src: string | null; type: MediaType }) {
  return (
    <span className="flex h-10 w-7 shrink-0 items-center justify-center overflow-hidden rounded-[4px] bg-muted">
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" className="h-full w-full object-cover" loading="lazy" />
      ) : (
        <TypeDot type={type} className="size-2.5" />
      )}
    </span>
  );
}
