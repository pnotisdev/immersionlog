import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * A number on a card: label, value, and one line of context. The trend slot takes a
 * sparkline or a meter. `hero` is the one figure a view leads with.
 */
export function StatTile({
  label,
  value,
  hint,
  trend,
  hero = false,
  className,
}: {
  label: ReactNode;
  value: ReactNode;
  hint?: ReactNode;
  trend?: ReactNode;
  hero?: boolean;
  className?: string;
}) {
  return (
    <div className={cn("flex min-w-0 flex-col rounded-xl border border-border bg-surface p-4 shadow-xs dark:shadow-none", className)}>
      <p className="truncate text-xs font-medium text-muted-foreground">{label}</p>
      <div className="mt-1.5 flex flex-wrap items-end justify-between gap-x-3 gap-y-2">
        <p className={cn("min-w-0 truncate font-semibold tracking-tight text-foreground tabular-nums", hero ? "text-[2rem] leading-10" : "text-2xl")}>{value}</p>
        {trend && <div className="shrink-0">{trend}</div>}
      </div>
      {/* A div, not a p: a hint may carry block content (the goal tile's meter). */}
      {hint && <div className="mt-1 truncate text-xs text-muted-foreground">{hint}</div>}
    </div>
  );
}

/**
 * Seven little columns for "this week": a trend at a glance, not a chart to read —
 * the full chart is on Reports. The current day is the accent, the rest a quiet step.
 */
export function WeekSpark({ days, label }: { days: { key: string; seconds: number; current: boolean; future: boolean }[]; label: string }) {
  const max = Math.max(1, ...days.map((d) => d.seconds));
  return (
    <svg width={7 * 9 - 3} height={32} role="img" aria-label={label} className="block">
      {days.map((d, i) => {
        const h = d.seconds > 0 ? Math.max(3, (d.seconds / max) * 32) : 2;
        return (
          <rect
            key={d.key}
            x={i * 9}
            y={32 - h}
            width={6}
            height={h}
            rx={1.5}
            fill={d.seconds > 0 ? (d.current ? "var(--primary)" : "color-mix(in oklab, var(--primary) 45%, var(--surface))") : "var(--border)"}
            opacity={d.future ? 0.5 : 1}
          />
        );
      })}
    </svg>
  );
}

/** A thin progress meter: the track is a light step of the fill's own hue. */
export function Meter({ percent, className }: { percent: number; className?: string }) {
  const p = Math.max(0, Math.min(100, percent));
  return (
    <div className={cn("h-1.5 w-full overflow-hidden rounded-full bg-[var(--viz-series-track)]", className)}>
      <div className="h-full rounded-full bg-primary transition-[width] duration-300" style={{ width: `${p}%` }} />
    </div>
  );
}
