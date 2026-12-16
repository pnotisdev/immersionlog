import Link from "next/link";
import type { ReactNode } from "react";
import { getT } from "@/lib/i18n/server";
import type { GoalWithProgress } from "@/lib/queries";
import { formatNumber } from "@/lib/format";
import { formatGoalDateRange } from "@/lib/goal-helpers";
import { MEDIA_TYPE_META } from "@/lib/media";
import { Card, CardContent } from "@/components/ui/card";
import { GoalMeter } from "./goal-meter";

function fmt(n: number, metric: GoalWithProgress["metric"]) {
  return metric === "time" ? (Math.round(n * 10) / 10).toLocaleString("en") : formatNumber(Math.round(n));
}

export async function GoalCard({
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
  const t = await getT();
  const unit = t.unit(goal.metric);
  const scope = goal.mediaType ? t(MEDIA_TYPE_META[goal.mediaType].label) : t("All media");
  const aheadRounded = Math.round(goal.percent - goal.expectedPercent);
  const done = goal.current >= goal.target;
  const over = goal.current - goal.target;
  const dateRange = formatGoalDateRange(goal.startDate, goal.endDate, t.locale);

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
          / {fmt(goal.target, goal.metric)}{t.locale === "ja" ? "" : " "}{unit}
        </span>
        <span className="ml-auto text-sm tabular-nums text-muted-foreground">{Math.round(goal.percent)}%</span>
      </div>
      <div className="mt-2">
        <GoalMeter percent={goal.percent} expectedPercent={goal.isActive ? goal.expectedPercent : undefined} />
      </div>

      <div className="mt-2 text-xs text-muted-foreground">
        {done ? (
          <>
            <span className="font-medium text-success">{t("Goal reached")}</span>
            {over > 0 && (
              <>
                {t.locale === "ja" ? "" : " "}
                {t("· +{x} {unit} over", { x: fmt(over, goal.metric), unit })}
              </>
            )}
          </>
        ) : goal.isPast ? (
          <>
            {t("Ended · {x} {unit} short", { x: fmt(goal.remaining, goal.metric), unit })}
          </>
        ) : goal.isActive ? (
          <>
            {t("{n} day left · need {x} {unit}/day · |{n} days left · need {x} {unit}/day · ", { n: goal.daysLeft, x: fmt(goal.perDayNeeded, goal.metric), unit })}
            {aheadRounded === 0 ? (
              <span className="text-[var(--viz-good)]">{t("on pace")}</span>
            ) : aheadRounded > 0 ? (
              <span className="text-[var(--viz-good)]">{t("ahead by {aheadRounded}%", { aheadRounded })}</span>
            ) : (
              <span>{t("behind by {aheadRounded}%", { aheadRounded: Math.abs(aheadRounded) })}</span>
            )}
          </>
        ) : (
          <>{t("Starts {dateRange}", { dateRange })}</>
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
