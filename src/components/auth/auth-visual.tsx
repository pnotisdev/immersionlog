import { subDays } from "date-fns";
import { BookOpen, Download, Upload } from "lucide-react";
import { formatCompact, formatDuration, formatNumber } from "@/lib/format";
import { buildHeatmapDays } from "@/lib/marketing-preview";
import { getCommunityPulse } from "@/lib/social-queries";
import { Mascot } from "@/components/layout/mascot";
import { Heatmap } from "@/components/stats/heatmap";

const FACTS = [
  {
    icon: BookOpen,
    title: "Study stays separate",
    body: "Grammar and kanji SRS never mix into your immersion hours.",
  },
  {
    icon: Upload,
    title: "Import existing history",
    body: "Bring in CSVs, Toggl logs, AniList, or MyAnimeList anytime.",
  },
  {
    icon: Download,
    title: "Own your data",
    body: "Download or restore a full JSON backup whenever you want.",
  },
];

/**
 * Right half of the auth screens (lg and up): an actual activity preview card,
 * three key product guarantees, and live community stats.
 */
export async function AuthVisual() {
  const pulse = await getCommunityPulse(subDays(new Date(), 7));
  const days = buildHeatmapDays().slice(-140);
  const weeklyHours = Math.round(pulse.secondsThisWeek / 3600);

  return (
    <aside aria-hidden className="hidden border-l border-border bg-surface-2/60 lg:flex lg:flex-col lg:justify-center lg:px-14 lg:py-14 xl:px-20">
      <div className="w-full max-w-[460px]">
        {/* The cat sits on top of the activity card, reading. Outside the card: it clips its overflow. */}
        <div className="relative">
          <Mascot size={80} perched className="absolute right-6 bottom-full" />
        <div className="overflow-hidden rounded-xl border border-border bg-surface">
          <div className="flex items-baseline justify-between gap-2 border-b border-border px-4 py-3">
            <span className="text-sm font-semibold">Activity</span>
            <span className="text-xs text-dim">Last 20 weeks</span>
          </div>
          <div className="p-4">
            <Heatmap days={days} minCell={4} maxCell={12} gap={3} />
          </div>
          <dl className="grid grid-cols-3 divide-x divide-border border-t border-border">
            {[
              ["Streak", "47 days"],
              ["Reading", "11.4k chars/h"],
              ["Backups", "JSON & CSV"],
            ].map(([k, v]) => (
              <div key={k} className="px-3.5 py-3">
                <dt className="text-[11px] text-dim">{k}</dt>
                <dd className="mt-0.5 text-xs font-semibold tabular-nums">{v}</dd>
              </div>
            ))}
          </dl>
        </div>
        </div>

        <ul className="mt-8 grid gap-4">
          {FACTS.map((f) => (
            <li key={f.title} className="flex items-start gap-3">
              <f.icon className="mt-0.5 size-4 shrink-0 text-primary" strokeWidth={1.75} aria-hidden />
              <div className="min-w-0">
                <p className="text-sm font-semibold">{f.title}</p>
                <p className="mt-0.5 text-sm text-muted-foreground">{f.body}</p>
              </div>
            </li>
          ))}
        </ul>

        {pulse.members > 0 && (
          <p className="mt-8 border-t border-border pt-5 text-sm text-dim">
            {formatNumber(pulse.members)} {pulse.members === 1 ? "learner" : "learners"}
            {weeklyHours >= 10
              ? ` · ${formatCompact(weeklyHours)} hours logged this week`
              : pulse.totalSeconds > 0
                ? ` · ${formatDuration(pulse.totalSeconds)} across ${formatNumber(pulse.totalSessions)} sessions`
                : null}
          </p>
        )}
      </div>
    </aside>
  );
}
