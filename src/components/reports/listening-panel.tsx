import Link from "next/link";
import type { Category } from "@/lib/categories";
import { categoryOf } from "@/lib/categories";
import { formatClock } from "@/lib/format";
import { getT } from "@/lib/i18n/server";
import { listeningReport, mean, type ListeningSession } from "@/lib/listening-report";
import { getSamples } from "@/lib/listening-store";
import { getSessionsInRange } from "@/lib/queries";
import { Panel } from "@/components/layout/panel";
import { Distribution } from "./distribution";

type Period = { from: Date; to: Date };
type Props = { userId: string; tz: string; sessions: ListeningSession[]; range: Period; prev: Period | null; category: Category | null };

export async function ListeningPanel({ userId, tz, sessions, range, prev, category }: Props) {
  const t = await getT();
  const [samples, earlier, oldSamples] = await Promise.all([
    getSamples(userId, range.from, range.to),
    prev ? getSessionsInRange(userId, prev.from, prev.to) : [],
    prev ? getSamples(userId, prev.from, prev.to) : [],
  ]);
  const r = listeningReport(sessions, samples, tz);
  if (!r.total) return null;
  const old = listeningReport(
    earlier.filter((s) => !category || categoryOf(s.mediaType) === category),
    oldSamples,
    tz,
  );
  const duration = (s: number) => (s < 60 ? formatClock(Math.round(s)).slice(3) : t.duration(Math.round(s)));
  const pct = (n: number, d: number) => (d ? Math.min(100, Math.round((100 * n) / d)) + "%" : "—");
  const delta = (n: number | null, o: number | null, digits = 0) => {
    if (n == null || o == null || !old.total) return "";
    const change = Number((n - o).toFixed(digits));
    return change ? (change > 0 ? "+" : "") + change : "±0";
  };
  const lookupRate = (x: typeof r) => (x.lookupSeconds ? (3600 * x.lookups) / x.lookupSeconds : null);
  const metrics = [
    [t("Listening time"), duration(r.total), old.total ? delta((100 * r.total) / old.total, 100) + "%" : "", t("All listening sessions")],
    [
      t("Speech pace"),
      mean(r.pace)?.toFixed(0) ?? "—",
      delta(mean(r.pace), mean(old.pace)),
      t("Mora/min · {n} covered", { n: pct(r.pace.seconds, r.total) }),
    ],
    [
      t("Content difficulty"),
      mean(r.difficulty)?.toFixed(2) ?? "—",
      delta(mean(r.difficulty), mean(old.difficulty), 2),
      t("Out of 5 · {n} covered", { n: pct(r.difficulty.seconds, r.total) }),
    ],
    [
      t("Lookups per hour"),
      lookupRate(r)?.toFixed(1) ?? "—",
      delta(lookupRate(r), lookupRate(old), 1),
      t("{n} with lookup data", { n: duration(r.lookupSeconds) }),
    ],
  ];
  const completed = r.progress.filter((v) => v.coverage >= 0.9).length;
  const replay = r.progress.reduce((n, v) => n + v.replay, 0);
  const playback = [
    [t("Measured playback"), duration(r.measured)],
    [t("Average playback speed"), r.measured ? (r.mediaTime / r.measured).toFixed(2) + "×" : "—"],
    [t("Subtitles on / off"), r.subtitles + r.noSubtitles ? duration(r.subtitles) + " / " + duration(r.noSubtitles) : "—"],
    [t("Captioned dialogue"), r.captioned ? duration(r.dialogue) + " / " + duration(r.captioned) : "—"],
    [t("Videos at least 90% watched"), r.progress.length ? completed + " / " + r.progress.length : "—"],
    [t("Replayed footage"), r.progress.length ? duration(replay) : "—"],
  ];
  const top = (list: [string, number][]) =>
    list.slice(0, 5).map(([label, n]) => (
      <div key={label} className="relative flex justify-between gap-2 py-1.5 text-sm">
        <span className="truncate">{label}</span>
        <span className="shrink-0 tabular-nums">{duration(n)}</span>
        <span className="absolute inset-x-0 bottom-0 h-0.5 rounded bg-primary/60" style={{ width: pct(n, list[0][1]) }} />
      </div>
    ));
  const trend = (key: "pace" | "difficulty") => {
    const points = r.trend.map(([day, values]) => ({ day, value: mean(values[key]) })).filter((p) => p.value != null);
    if (points.length < 2) return null;
    const max = Math.max(1, ...points.map((p) => p.value!));
    return (
      <div className="min-w-0">
        <h3 className="text-sm font-medium">{key === "pace" ? t("Daily speech pace") : t("Daily difficulty")}</h3>
        <div className="mt-3 flex h-20 items-end gap-px">
          {points.map(({ day, value }) => (
            <span
              tabIndex={0}
              key={day}
              title={day + " · " + value!.toFixed(key === "pace" ? 0 : 2)}
              className="group relative flex-1 rounded-t-sm bg-primary/60 hover:bg-primary focus:bg-primary"
              style={{ height: Math.max(2, (100 * value!) / max) + "%" }}
            >
              <span className="absolute bottom-full left-1/2 z-10 hidden -translate-x-1/2 whitespace-nowrap rounded bg-foreground px-2 py-1 text-xs text-background group-hover:block group-focus:block">
                {day} · {value!.toFixed(key === "pace" ? 0 : 2)}
              </span>
            </span>
          ))}
        </div>
        <div className="mt-1 flex justify-between text-xs text-muted-foreground">
          <span>{points[0].day}</span>
          <span>{points.at(-1)?.day}</span>
        </div>
      </div>
    );
  };
  const totalWords = r.words.reduce((n, [, count]) => n + count, 0);
  return (
    <section className="grid gap-4" id="listening">
      <Panel
        title={t("Listening progress")}
        description={old.total ? t("Changes compare the same portion of the previous period.") : t("Based on sessions in this period.")}
        bodyClassName="grid gap-5"
      >
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          {metrics.map(([label, value, change, hint]) => (
            <div key={label}>
              <div className="text-xs text-muted-foreground">{label}</div>
              <div className="my-1 text-xl font-semibold tabular-nums">
                {value} <span className="text-xs font-normal text-muted-foreground">{change}</span>
              </div>
              <div className="text-xs text-muted-foreground">{hint}</div>
            </div>
          ))}
        </div>
        <div className="grid gap-5 md:grid-cols-2 empty:hidden">
          {trend("pace")}
          {trend("difficulty")}
        </div>
        <div className="grid gap-x-8 gap-y-2 border-t pt-4 sm:grid-cols-2">
          {playback.map(([label, value]) => (
            <div key={label} className="flex justify-between gap-2 text-sm">
              <span className="text-muted-foreground">{label}</span>
              <span className="tabular-nums">{value}</span>
            </div>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">
          {t(
            "Pace and difficulty use time-weighted Jiten or transcript estimates. Dialogue uses timed Japanese cues during measured playback. Missing data appears as a dash.",
          )}{" "}
          {!r.measured && (
            <Link className="underline" href="/settings#extension">
              {t("Get the updated extension")}
            </Link>
          )}
        </p>
        {!!r.progress.length && (
          <details>
            <summary className="cursor-pointer text-sm">
              {t("Video coverage in this period")} · {r.progress.length}/{r.videos}
            </summary>
            <div className="mt-3 grid max-h-72 gap-3 overflow-auto">
              {r.progress.map((v) => (
                <Link className="flex items-center justify-between gap-3 text-sm hover:underline" key={v.id} href={"/media/" + v.id}>
                  <span className="truncate">{v.title}</span>
                  <span className="shrink-0 tabular-nums">
                    {pct(v.coverage, 1)} · {duration(v.unplayed)} {t("unplayed")}
                  </span>
                </Link>
              ))}
            </div>
          </details>
        )}
        <details>
          <summary className="cursor-pointer text-sm">
            {t("Channels, genres and time of day")} · {r.channels.length} {t("channels")}
          </summary>
          <div className="my-4 grid gap-5 sm:grid-cols-2">
            {!!r.channels.length && (
              <div>
                <h3 className="font-medium">{t("Top channels")}</h3>
                {top(r.channels)}
              </div>
            )}
            {!!r.genres.length && (
              <div>
                <h3 className="font-medium">{t("Genres and tags")}</h3>
                {top(r.genres)}
              </div>
            )}
          </div>
          <Distribution
            values={r.hours}
            labels={r.hours.map((_, i) => String(i))}
            titles={r.hours.map((_, i) => i + ":00")}
            labelEvery={3}
          />
        </details>
      </Panel>
      <Panel
        title={t("Vocabulary exposure")}
        action={
          <Link className="text-sm text-primary hover:underline" href="/stats/vocabulary">
            {t("Explore words")} →
          </Link>
        }
        bodyClassName="grid gap-3"
      >
        {totalWords ? (
          <>
            <div className="flex flex-wrap gap-5">
              {[
                [t("Word encounters"), totalWords],
                [t("Distinct forms"), r.words.length],
                [t("Seen 10+ times"), r.words.filter(([, n]) => n >= 10).length],
                [t("Unique kanji"), new Set(r.words.flatMap(([w]) => w.match(/[一-龯]/g) ?? [])).size],
                [t("Grammar patterns"), r.grammar],
              ].map(([label, n]) => (
                <div key={label}>
                  <div className="text-lg font-semibold tabular-nums">{n.toLocaleString()}</div>
                  <div className="text-xs text-muted-foreground">{label}</div>
                </div>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">
              {t("Counts come from played cues and transcripts attached to individual sessions. Exposure does not imply mastery.")}{" "}
              {r.manual > 0 && t("{n} manual transcript samples", { n: r.manual })}
            </p>
          </>
        ) : (
          <p className="text-sm text-muted-foreground">
            {t("Play a video with Japanese captions using the updated extension or attach a transcript when logging a session.")}
          </p>
        )}
      </Panel>
    </section>
  );
}
