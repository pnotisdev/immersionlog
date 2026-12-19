import { and, eq, sql } from "drizzle-orm";
import Link from "next/link";
import { db } from "@/db";
import { immersionSessions, listeningSamples, titleVocabulary } from "@/db/schema";
import { formatClock } from "@/lib/format";
import { getT } from "@/lib/i18n/server";
import { unionRanges, type Playback } from "@/lib/listening";
import { coverage, wordMatcher } from "@/lib/vocabulary";
import { getWordLists } from "@/lib/vocabulary-queries";
import { Panel } from "@/components/layout/panel";

export async function VideoProgress({ id, userId, runtime }: { id: string; userId: string; runtime: number | null }) {
  const t = await getT();
  const [rows, profile] = await Promise.all([
    db
      .select({
        runs: sql<Playback["runs"]>`${listeningSamples.data}->'runs'`,
        duration: sql<number | null>`(${listeningSamples.data}->>'runtime')::float8`,
      })
      .from(listeningSamples)
      .innerJoin(immersionSessions, eq(immersionSessions.id, listeningSamples.sessionId))
      .where(and(eq(immersionSessions.userId, userId), eq(immersionSessions.mediaItemId, id), eq(listeningSamples.mediaItemId, id))),
    db.query.titleVocabulary.findFirst({ where: eq(titleVocabulary.mediaItemId, id) }),
  ]);
  const length = runtime ?? rows.find((r) => r.duration)?.duration;
  const watched = length ? unionRanges(rows.flatMap((r) => r.runs.map(([a, b]): [number, number] => [a, Math.min(length, b)]))) : [];
  if (!watched.length && !profile) return null;
  const lists = profile ? await getWordLists(userId) : null;
  const match =
    profile && lists
      ? coverage(profile.words, profile.readings, wordMatcher(lists.known, lists.readings), wordMatcher(lists.studying, lists.readings))
      : null;
  const seconds = watched.reduce((total, [a, b]) => total + b - a, 0);
  return (
    <Panel title={t("My video progress")} bodyClassName="grid gap-3">
      {!!length && !!watched.length && (
        <>
          <div className="flex items-center justify-between text-sm tabular-nums">
            <span>
              {formatClock(seconds)} / {formatClock(length)}
            </span>
            <span>
              {Math.floor((100 * seconds) / length)}% {t("watched")}
            </span>
          </div>
          <div className="relative h-3 overflow-hidden rounded bg-muted">
            {watched.map(([a, b]) => (
              <span
                key={a}
                title={formatClock(a) + " – " + formatClock(b)}
                className="absolute inset-y-0 bg-primary"
                style={{ left: (100 * a) / length + "%", width: (100 * (b - a)) / length + "%" }}
              />
            ))}
          </div>
          <p className="text-xs text-muted-foreground">
            {t("The bar shows all measured sections. Replays count once toward the 90% completion threshold.")}
          </p>
        </>
      )}
      {match && (
        <Link className="text-sm text-primary hover:underline" href="/stats/vocabulary">
          {match.percent == null
            ? t("Add known words to estimate coverage")
            : t("{n}% of caption words match your list", { n: match.percent.toFixed(1) })}{" "}
          →
        </Link>
      )}
      {!!match?.targets.length && (
        <p className="text-sm">
          {t("Studying")} · {match.targets.slice(0, 12).join("、")}
        </p>
      )}
    </Panel>
  );
}
