import Link from "next/link";
import type { ReactNode } from "react";
import type { GoalWithProgress } from "@/lib/queries";
import { formatNumber } from "@/lib/format";
import { formatGoalDateRange } from "@/lib/goal-helpers";
import { GOAL_METRIC_LABELS, MEDIA_TYPE_META } from "@/lib/media";
import { Card, CardContent } from "@/components/ui/card";
import { GoalMeter } from "./goal-meter";

function fmt(n: number, metric: GoalWithProgress["metric"]) {
  return metric === "time" ? (Math.round(n * 10) / 10).toLocaleString("en") : formatNumber(Math.round(n));
}

export function GoalCard({
  goal,
  actions,
  compact = false,
  bare = false,
  linkTitle = true,
}: {
  goal: GoalWithProgress;
  actions?: ReactNode;
  compact?: boolean;
  /** No card of its own, for a list of goals inside a Panel. */
  bare?: boolean;
  /** Link the goal title to /goals (true on dashboard, false on /goals itself). */
  linkTitle?: boolean;
}) {
  const unit = GOAL_METRIC_LABELS[goal.metric];
  const scope = goal.mediaType ? MEDIA_TYPE_META[goal.mediaType].label : "All media";
  const aheadRounded = Math.round(goal.percent - goal.expectedPercent);
  const done = goal.current >= goal.target;
  const over = goal.current - goal.target;
  const dateRange = formatGoalDateRange(goal.startDate, goal.endDate);

  const body = (
    <>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          {linkTitle ? (
            <Link href="/goals" className="block truncate font-medium hover:underline">
              {goal.title}
            </Link>
          ) : (
            <h3 className="truncate font-medium">{goal.title}</h3>
          )}
          <div className="text-xs text-muted-foreground">
            {scope} · {dateRange}
          </div>
        </div>
        {actions}
      </div>

      <div className="mt-3 flex items-baseline gap-1.5">
        <span className="text-2xl font-semibold tracking-tight">{fmt(goal.current, goal.metric)}</span>
        <span className="text-sm text-muted-foreground">
          / {fmt(goal.target, goal.metric)} {unit}
        </span>
        <span className="ml-auto text-sm tabular-nums text-muted-foreground">{Math.round(goal.percent)}%</span>
      </div>
      <div className="mt-2">
        <GoalMeter percent={goal.percent} expectedPercent={goal.isActive ? goal.expectedPercent : undefined} />
      </div>

      <div className="mt-2 text-xs text-muted-foreground">
        {done ? (
          <>
            <span className="font-medium text-success">Goal reached</span>
            {over > 0 && (
              <>
                {" "}
                · +{fmt(over, goal.metric)} {unit} over
              </>
            )}
          </>
        ) : goal.isPast ? (
          <>
            Ended · {fmt(goal.remaining, goal.metric)} {unit} short
          </>
        ) : goal.isActive ? (
          <>
            {goal.daysLeft} day{goal.daysLeft === 1 ? "" : "s"} left · need {fmt(goal.perDayNeeded, goal.metric)} {unit}/day
            {" · "}
            {aheadRounded === 0 ? (
              <span className="text-[var(--viz-good)]">on pace</span>
            ) : aheadRounded > 0 ? (
              <span className="text-[var(--viz-good)]">ahead by {aheadRounded}%</span>
            ) : (
              <span>behind by {Math.abs(aheadRounded)}%</span>
            )}
          </>
        ) : (
          <>Starts {dateRange}</>
        )}
      </div>
    </>
  );

  if (bare) return <div>{body}</div>;
  return (
    <Card className={compact ? "py-4" : undefined}>
      <CardContent className={compact ? "px-4" : undefined}>{body}</CardContent>
    </Card>
  );
}
