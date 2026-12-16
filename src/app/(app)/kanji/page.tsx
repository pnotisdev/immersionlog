import type { Metadata } from "next";
import Link from "next/link";
import { getT } from "@/lib/i18n/server";
import { rich } from "@/lib/i18n/rich";
import { KANJI_GROUPS } from "@/lib/kanji";
import { getKanjiOverview } from "@/lib/kanji-queries";
import { requireUser } from "@/lib/session";
import { PageHeader } from "@/components/layout/page-header";
import { Panel } from "@/components/layout/panel";
import { StatStrip } from "@/components/stats/stat-strip";
import { ForecastBars } from "@/components/grammar/forecast-bars";
import { KanjiCard } from "@/components/kanji/kanji-card";
import { KanjiSettingsDialog } from "@/components/kanji/kanji-settings";
import { Button } from "@/components/ui/button";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())("Kanji") };
}

export default async function KanjiPage() {
  const t = await getT();
  const user = await requireUser();
  const tz = user.timezone ?? "UTC";
  const now = new Date();
  const o = await getKanjiOverview(user.id, tz, now);
  const next24 = o.hours.reduce((a, h) => a + h.count, 0);
  const clock = new Intl.DateTimeFormat(t.locale, { hour: "numeric", minute: "2-digit", timeZone: tz });

  return (
    <div className="grid gap-6">
      <PageHeader
        title={t("Kanji")}
        description={t("All 2,136 jōyō kanji on a review schedule: meaning, on'yomi and kun'yomi")}
        actions={
          <>
            <KanjiSettingsDialog initial={o.settings} />
            {o.newAvailable > 0 && (
              <Button variant={o.dueNow > 0 ? "outline" : "default"} size="lg" nativeButton={false} render={<Link href="/kanji/learn" />}>
                {t("Learn new ({newAvailable})", { newAvailable: o.newAvailable })}
              </Button>
            )}
            {o.dueNow > 0 ? (
              <Button size="lg" nativeButton={false} render={<Link href="/kanji/review" />}>
                {t("Start reviews ({dueNow})", { dueNow: o.dueNow })}
              </Button>
            ) : (
              <Button size="lg" variant="outline" disabled>
                {t("No reviews due")}
              </Button>
            )}
          </>
        }
      />

      {o.learnedCount === 0 && (
        <p className="text-meta text-muted-foreground">
          {t("Learn a few kanji a day: each review asks its meaning, then its on'yomi and kun'yomi. Start from any grade below.")}
        </p>
      )}

      <StatStrip
        stats={[
          { label: t("Due now"), value: o.dueNow, hero: true, hint: o.dueNow === 0 && o.nextDueAt ? t("next {x}", { x: t.dueIn(o.nextDueAt, now) }) : undefined },
          { label: t("Due today"), value: o.dueToday, hint: o.days[1] ? t("{count} tomorrow", { count: o.days[1].count }) : undefined },
          { label: t("New today"), value: o.newAvailable, hint: t("{unlockedToday} of {dailyNewLimit} learned", { unlockedToday: o.unlockedToday, dailyNewLimit: o.settings.dailyNewLimit }) },
          { label: t("Learned"), value: o.learnedCount, hint: t("of {total}", { total: o.total }) },
        ]}
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {KANJI_GROUPS.map((g) => {
          const p = o.groups.find((x) => x.groupId === g.id)!;
          return <KanjiCard key={g.id} group={g} total={p.total} learned={p.learned} canLearn={o.newAvailable > 0 && p.learned < p.total} />;
        })}
      </div>

      <Panel
        title={t("Next 24 hours")}
        description={next24 > 0 ? (
            <>
              {t("{n} review coming up|{n} reviews coming up", { n: next24 })}
              {o.nextDueAt && <>{" "}{t("· next at {date}", { date: clock.format(o.nextDueAt) })}</>}
            </>
          ) : (t("Nothing new comes due in the next day"))}
      >
        <ForecastBars hours={o.hours} />
      </Panel>

      <p className="text-micro text-dim">
        {rich(t("Kanji reviews are study, not immersion: they don't log time or earn XP. Kanji data from KANJIDIC2 (EDRDG), used under <a>CC BY-SA 4.0</a>, via kanjiapi.dev."), {
          a: (c) => <a href="https://creativecommons.org/licenses/by-sa/4.0/" className="underline" rel="noreferrer">{c}</a>,
        })}
      </p>
    </div>
  );
}
