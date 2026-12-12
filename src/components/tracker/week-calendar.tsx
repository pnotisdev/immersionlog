"use client";

import { useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import { TZDate } from "@date-fns/tz";
import { toast } from "sonner";
import { dayStart } from "@/lib/dates";
import { typeColor } from "@/lib/categories";
import { formatDuration } from "@/lib/format";
import { MEDIA_TYPE_META } from "@/lib/media";
import { cn } from "@/lib/utils";
import type { LibraryPick } from "@/components/library/types";
import { SessionDialog } from "@/components/sessions/session-dialog";
import type { SessionFormValues } from "@/components/sessions/session-form";
import type { SessionView } from "@/components/sessions/types";
import { useNow } from "./use-now";

const HOUR = 44; // px per hour
const utc = (key: string) => new Date(`${key}T00:00:00Z`);
const WD = new Intl.DateTimeFormat("en", { timeZone: "UTC", weekday: "short" });

function shiftKey(key: string, days: number) {
  const d = utc(key);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

interface Block {
  session: SessionView;
  day: number;
  /** Minutes from local midnight. */
  start: number;
  end: number;
  lane: number;
  lanes: number;
  /** This block continues a session that started the day before. */
  continued: boolean;
}

/** Lay overlapping blocks side by side: greedy lanes within each cluster of overlaps. */
function layout(blocks: Omit<Block, "lane" | "lanes">[]): Block[] {
  const out: Block[] = [];
  const byDay = new Map<number, Omit<Block, "lane" | "lanes">[]>();
  for (const b of blocks) byDay.set(b.day, [...(byDay.get(b.day) ?? []), b]);
  for (const list of byDay.values()) {
    list.sort((a, b) => a.start - b.start || b.end - a.end);
    let cluster: Block[] = [];
    let clusterEnd = -1;
    const flush = () => {
      const lanes = Math.max(1, ...cluster.map((c) => c.lane + 1));
      for (const c of cluster) c.lanes = lanes;
      out.push(...cluster);
      cluster = [];
    };
    for (const b of list) {
      if (b.start >= clusterEnd && cluster.length) flush();
      const laneEnds: number[] = [];
      for (const c of cluster) laneEnds[c.lane] = Math.max(laneEnds[c.lane] ?? 0, c.end);
      let lane = laneEnds.findIndex((end) => end <= b.start);
      if (lane === -1) lane = laneEnds.length;
      cluster.push({ ...b, lane, lanes: 1 });
      clusterEnd = Math.max(clusterEnd, b.end);
    }
    if (cluster.length) flush();
  }
  return out;
}

/**
 * A week as a calendar, the way Toggl draws it: one column per day, every entry a block
 * at its real time and length, coloured by medium. Click a block to edit it; click an
 * empty slot to log something at that time.
 */
export function WeekCalendar({
  sessions,
  weekStart,
  todayKey,
  tz,
  entries,
}: {
  sessions: SessionView[];
  /** Monday, "YYYY-MM-DD". */
  weekStart: string;
  todayKey: string;
  tz: string;
  entries: LibraryPick[];
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const now = useNow(60_000);
  const [editing, setEditing] = useState<SessionView | null>(null);
  const [creating, setCreating] = useState<Partial<SessionFormValues> | null>(null);
  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => shiftKey(weekStart, i)), [weekStart]);

  const { blocks, totals } = useMemo(() => {
    const raw: Omit<Block, "lane" | "lanes">[] = [];
    const totals = new Array<number>(7).fill(0);
    for (const s of sessions) {
      const start = new TZDate(new Date(s.startedAt), tz);
      const key = `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, "0")}-${String(start.getDate()).padStart(2, "0")}`;
      let day = days.indexOf(key);
      let from = start.getHours() * 60 + start.getMinutes() + start.getSeconds() / 60;
      let left = s.durationSeconds / 60;
      let continued = false;
      // Split at midnight so a late session carries into the next column.
      while (left > 0 && day < 7) {
        const span = Math.min(left, 1440 - from);
        if (day >= 0) {
          raw.push({ session: s, day, start: from, end: from + span, continued });
          totals[day] += span * 60;
        }
        left -= span;
        from = 0;
        day++;
        continued = true;
      }
    }
    return { blocks: layout(raw), totals };
  }, [sessions, days, tz]);

  // Open scrolled to the morning, or to the earliest entry if that's earlier.
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const earliest = blocks.length ? Math.min(...blocks.map((b) => b.start)) / 60 : 8;
    el.scrollTop = Math.max(0, Math.min(earliest, 8) - 0.5) * HOUR;
    // Only on mount / week change, not on every refresh.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [weekStart]);

  const nowMinutes = now ? (() => { const n = new TZDate(now, tz); return n.getHours() * 60 + n.getMinutes(); })() : null;
  const todayIndex = days.indexOf(todayKey);

  function onSlotClick(e: MouseEvent<HTMLDivElement>, dayIndex: number) {
    if ((e.target as HTMLElement).closest("button")) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const minutes = Math.max(0, Math.min(1425, Math.floor(((e.clientY - rect.top) / HOUR) * 4) * 15));
    const startedAt = new Date(dayStart(days[dayIndex], tz).getTime() + minutes * 60_000);
    // `now` is minute-rounded; close enough to stop a block being logged in the future.
    const ahead = (now?.getTime() ?? 0) - startedAt.getTime();
    if (ahead < 60_000) {
      toast("That time hasn't happened yet. Use the timer for what you're doing now.");
      return;
    }
    setCreating({ startedAt, durationSeconds: Math.min(30 * 60, Math.floor(ahead / 60_000) * 60) });
  }

  return (
    <div className="overflow-hidden rounded-xl border border-border bg-surface shadow-xs dark:shadow-none">
      <div className="overflow-x-auto">
        <div className="min-w-[680px]">
          {/* Day headers */}
          <div className="grid grid-cols-[3.25rem_repeat(7,minmax(0,1fr))] border-b border-border">
            <div />
            {days.map((k, i) => (
              <div key={k} className={cn("border-l border-border px-2 py-2", i === todayIndex && "bg-accent/40")}>
                <p className={cn("text-xs text-muted-foreground", i === todayIndex && "font-medium text-accent-foreground")}>
                  {WD.format(utc(k))} <span className="tabular-nums">{Number(k.slice(8))}</span>
                </p>
                <p className="text-sm font-semibold tabular-nums">{formatDuration(totals[i])}</p>
              </div>
            ))}
          </div>

          <div ref={scroller} className="relative max-h-[min(640px,65vh)] overflow-y-auto">
            <div className="relative grid grid-cols-[3.25rem_repeat(7,minmax(0,1fr))]" style={{ height: HOUR * 24 }}>
              {/* Hour gutter */}
              <div className="relative">
                {Array.from({ length: 24 }, (_, h) => (
                  <span key={h} className="absolute right-2 -translate-y-1/2 text-[11px] text-muted-foreground tabular-nums" style={{ top: h * HOUR }}>
                    {h === 0 ? "" : `${String(h).padStart(2, "0")}:00`}
                  </span>
                ))}
              </div>
              {days.map((k, di) => (
                <div
                  key={k}
                  className={cn("relative cursor-copy border-l border-border", di === todayIndex && "bg-accent/20")}
                  onClick={(e) => onSlotClick(e, di)}
                  title="Click to log time here"
                >
                  {Array.from({ length: 24 }, (_, h) => (
                    <div key={h} className="pointer-events-none absolute inset-x-0 border-t border-border/60" style={{ top: h * HOUR }} />
                  ))}
                  {blocks
                    .filter((b) => b.day === di)
                    .map((b) => {
                      const s = b.session;
                      const top = (b.start / 60) * HOUR;
                      const height = Math.max(16, ((b.end - b.start) / 60) * HOUR - 2);
                      const color = typeColor(s.mediaType);
                      const what = s.title ?? s.label ?? MEDIA_TYPE_META[s.mediaType].label;
                      return (
                        <button
                          key={`${s.id}-${di}`}
                          type="button"
                          onClick={() => setEditing(s)}
                          title={`${what} · ${formatDuration(s.durationSeconds)}`}
                          className="absolute overflow-hidden rounded-[5px] border-l-[3px] px-1.5 py-0.5 text-left text-[11px] leading-tight text-foreground transition-[filter] hover:brightness-95 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none dark:hover:brightness-125"
                          style={{
                            top: top + 1,
                            height,
                            left: `calc(${(b.lane / b.lanes) * 100}% + 2px)`,
                            width: `calc(${100 / b.lanes}% - 4px)`,
                            borderLeftColor: color,
                            background: `color-mix(in oklab, ${color} 18%, var(--surface))`,
                          }}
                        >
                          <span className="block truncate font-medium">{what}</span>
                          {height >= 30 && !b.continued && (
                            <span className="block truncate text-muted-foreground tabular-nums">{formatDuration(s.durationSeconds)}</span>
                          )}
                        </button>
                      );
                    })}
                  {di === todayIndex && nowMinutes != null && (
                    <div className="pointer-events-none absolute inset-x-0 z-10 flex items-center" style={{ top: (nowMinutes / 60) * HOUR }}>
                      <span className="-ml-1 size-2 rounded-full bg-primary" />
                      <span className="h-px flex-1 bg-primary" />
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      <SessionDialog
        open={editing !== null}
        onOpenChange={(o) => !o && setEditing(null)}
        title="Edit entry"
        formKey={editing?.id}
        entries={entries}
        tz={tz}
        sessionId={editing?.id}
        initial={
          editing
            ? {
                mediaItemId: editing.mediaItemId,
                mediaType: editing.mediaType,
                label: editing.label ?? "",
                startedAt: new Date(editing.startedAt),
                durationSeconds: editing.durationSeconds,
                amount: editing.amount,
                amountUnit: editing.amountUnit,
                notes: editing.notes ?? "",
              }
            : undefined
        }
        onDone={() => setEditing(null)}
      />
      <SessionDialog
        open={creating !== null}
        onOpenChange={(o) => !o && setCreating(null)}
        title="Log time"
        formKey={creating?.startedAt?.toISOString()}
        entries={entries}
        tz={tz}
        initial={creating ?? undefined}
        onDone={() => setCreating(null)}
      />
    </div>
  );
}
