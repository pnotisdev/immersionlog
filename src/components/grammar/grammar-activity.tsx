import { getT } from "@/lib/i18n/server";
import { rich } from "@/lib/i18n/rich";
import type { HeatmapActivity } from "@/lib/queries";
import { formatNumber } from "@/lib/format";
import { Panel, PanelLink } from "@/components/layout/panel";
import { StatStrip } from "@/components/stats/stat-strip";
import { Heatmap, HeatmapLegend, type HeatmapDay } from "@/components/stats/heatmap";

const DAYS = 365;

function shiftKey(key: string, days: number): string {
  const d = new Date(key + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/**
 * Grammar reviews on the stats page: their own numbers and heatmap, kept apart from the
 * immersion figures above them. Reviews are study, not immersion, so they never add to
 * hours or XP.
 */
export async function GrammarActivity({
  activity,
  learned,
  burned,
  className,
}: {
  /** Review counts per day, from getGrammarHeatmap. */
  activity: HeatmapActivity;
  learned: number;
  burned: number;
  className?: string;
}) {
  const t = await getT();
  const byKey = new Map(activity.days.map(([k, reviews, correct]) => [k, { reviews, correct }]));
  const days: HeatmapDay[] = [];
  for (let i = DAYS - 1; i >= 0; i--) {
    const key = shiftKey(activity.today, -i);
    const d = byKey.get(key);
    days.push({ key, seconds: d?.reviews ?? 0, sessions: d?.correct ?? 0 });
  }

  const last30 = days.slice(-30);
  const reviews30 = last30.reduce((a, d) => a + d.seconds, 0);
  const correct30 = last30.reduce((a, d) => a + (d.sessions ?? 0), 0);
  const active30 = last30.filter((d) => d.seconds > 0).length;
  const yearTotal = days.reduce((a, d) => a + d.seconds, 0);

  return (
    <section className={className}>
      <StatStrip
        stats={[
          { label: t("Grammar reviews"), value: formatNumber(reviews30), hint: t("last 30 days") },
          { label: t("Accuracy"), value: reviews30 ? `${Math.round((correct30 / reviews30) * 100)}%` : "—", hint: t("last 30 days") },
          {
            label: t("Reviews per day"),
            value: active30 ? formatNumber(Math.round(reviews30 / active30)) : "—",
            hint: t("on {n} active day|on {n} active days", { n: active30 }),
          },
          { label: t("Points learned"), value: formatNumber(learned), hint: t("{burned} burned", { burned }) },
        ]}
      />
      {/* A year of empty squares says nothing the zero above doesn't. */}
      {yearTotal > 0 && (
        <Panel
          className="mt-6"
          title={t("Grammar reviews")}
          description={<>
              {rich(t("<s>{yearTotal}</s> in the past 12 months · study time, not immersion", { yearTotal }), {
                s: (c) => <span className="font-medium text-foreground tabular-nums">{c}</span>,
              })}
            </>}
          action={<PanelLink href="/grammar">{t("Grammar")}</PanelLink>}
        >
          <Heatmap
            days={days}
            highlightKey={activity.today}
            unit={{ one: "review", many: "reviews", detail: "right" }}
            label={t("Daily grammar reviews heatmap")}
          />
          <div className="mt-3 flex justify-end">
            <HeatmapLegend />
          </div>
        </Panel>
      )}
    </section>
  );
}
