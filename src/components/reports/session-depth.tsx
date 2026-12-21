import { getT } from "@/lib/i18n/server";
import { rich } from "@/lib/i18n/rich";
import type { PaceInsights } from "@/lib/report-insights";
import { Progress } from "@/components/ui/progress";

const DEPTH_COLORS = ["bg-muted-foreground/45", "bg-[var(--viz-seq-3)]", "bg-primary", "bg-[var(--viz-good)]"] as const;

export async function SessionDepth({ insights }: { insights: PaceInsights }) {
  const t = await getT();
  const totalSessions = Math.max(
    1,
    insights.depthBuckets.reduce((sum, b) => sum + b.count, 0),
  );
  const milestone = insights.nextMilestone;

  return (
    <div className="grid gap-6 lg:grid-cols-2 lg:gap-8">
      <div className="grid gap-4">
        <div className="flex items-baseline justify-between gap-2">
          <div>
            <p className="text-xs text-muted-foreground">{t("Median session")}</p>
            <p className="mt-0.5 text-xl font-semibold tracking-tight tabular-nums">
              {insights.medianSessionSeconds > 0 ? t.duration(insights.medianSessionSeconds) : "—"}
            </p>
          </div>
          <div className="text-right">
            <p className="text-xs text-muted-foreground">{t("Consistency")}</p>
            <p className="mt-0.5 text-sm font-medium tabular-nums">
              {insights.consistencyPct != null ? t("{consistencyPct}% days active", { consistencyPct: insights.consistencyPct }) : "—"}
              {insights.longestStreakInRange > 0 && t(" · {n} day max run| · {n} days max run", { n: insights.longestStreakInRange })}
            </p>
          </div>
        </div>

        <div className="flex h-2 w-full gap-0.5 overflow-hidden rounded-full bg-muted/40" aria-label={t("Session length distribution")}>
          {insights.depthBuckets.map((b, i) =>
            b.count > 0 ? (
              <div
                key={b.id}
                className={DEPTH_COLORS[i]}
                style={{ width: `${(b.count / totalSessions) * 100}%` }}
                title={`${t(b.label)} (${t(b.rangeLabel)}): ${t("{n} session|{n} sessions", { n: b.count })} · ${t.duration(b.seconds)}`}
              />
            ) : null,
          )}
        </div>

        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          {insights.depthBuckets.map((b, i) => (
            <div key={b.id} className="rounded-md border border-border bg-background/50 px-2.5 py-2">
              <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                <span className={`size-2 rounded-full ${DEPTH_COLORS[i]}`} aria-hidden />
                <span>{t(b.label)}</span>
              </div>
              <p className="mt-0.5 text-sm font-semibold tabular-nums">{b.count}</p>
              <p className="text-[10px] text-dim tabular-nums">
                {t(b.rangeLabel)} · {t.duration(b.seconds)}
              </p>
            </div>
          ))}
        </div>
      </div>

      {milestone && (
        <div className="flex flex-col justify-between gap-4 rounded-xl border border-border/70 bg-background/40 p-4">
          <div className="flex items-baseline justify-between gap-3">
            <div>
              <p className="text-xs text-muted-foreground">{t("Next lifetime milestone")}</p>
              <p className="mt-0.5 text-xl font-semibold tracking-tight tabular-nums">
                {t("{targetHours}h target", { targetHours: milestone.targetHours })}
              </p>
            </div>
            <span className="text-sm font-medium text-primary tabular-nums">{milestone.progressPct}%</span>
          </div>

          <div>
            <Progress value={milestone.progressPct} />
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground tabular-nums">
              <span>{t("{time} logged", { time: t.duration(milestone.currentHours * 3600) })}</span>
              <span>{t("{time} remaining", { time: t.duration((milestone.remainingHours >= 10 ? Math.ceil(milestone.remainingHours) : milestone.remainingHours) * 3600) })}</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-3 text-xs text-muted-foreground">
            <span>
              {rich(t("30-day pace: <s>{x}</s>", { x: insights.rollingDailySeconds >= 60 ? t("{time}/day", { time: t.duration(insights.rollingDailySeconds) }) : t("< 1m/day") }), {
                s: (c) => <span className="font-medium text-foreground tabular-nums">{c}</span>,
              })}
            </span>
            {milestone.etaDate && milestone.daysRemaining != null ? (
              <span>
                {rich(t("Est. reach <s>{date}</s> ({n} day)|Est. reach <s>{date}</s> ({n} days)", { date: t.date(milestone.etaDate), n: milestone.daysRemaining }), {
                  s: (c) => <span className="font-medium text-foreground">{c}</span>,
                })}
              </span>
            ) : (
              <span>{t("Log regularly to project ETA")}</span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
