import type { Metadata } from "next";
import Link from "next/link";
import { getT } from "@/lib/i18n/server";
import { rich } from "@/lib/i18n/rich";
import { DECKS } from "@/lib/grammar/decks";
import { getGrammarOverview } from "@/lib/grammar-queries";
import { requireUser } from "@/lib/session";
import { PageHeader } from "@/components/layout/page-header";
import { Panel } from "@/components/layout/panel";
import { StatStrip } from "@/components/stats/stat-strip";
import { ForecastBars } from "@/components/grammar/forecast-bars";
import { GrammarSettingsDialog } from "@/components/grammar/settings-dialog";
import { DeckCard } from "@/components/grammar/deck-card";
import { Button } from "@/components/ui/button";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())("Grammar") };
}

export default async function GrammarPage() {
  const t = await getT();
  const user = await requireUser();
  const tz = user.timezone ?? "UTC";
  const now = new Date();
  const o = await getGrammarOverview(user.id, tz, now);
  const next24 = o.hours.reduce((a, h) => a + h.count, 0);
  const clock = new Intl.DateTimeFormat(t.locale, { hour: "numeric", minute: "2-digit", timeZone: tz });

  return (
    <div className="grid gap-6">
      <PageHeader
        title={t("Grammar")}
        description={t("Grammar points on a review schedule, one sentence at a time")}
        actions={
          <>
            <GrammarSettingsDialog initial={o.settings} />
            {o.newAvailable > 0 && (
              <Button variant={o.dueNow > 0 ? "outline" : "default"} size="lg" nativeButton={false} render={<Link href="/grammar/learn" />}>
                {t("Learn new ({newAvailable})", { newAvailable: o.newAvailable })}
              </Button>
            )}
            {o.dueNow > 0 ? (
              <Button size="lg" nativeButton={false} render={<Link href="/grammar/review" />}>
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
          {t("Learn a few points a day, answer one sentence for each, and they come back for review at growing gaps. Pick any level below.")}
        </p>
      )}

      <StatStrip
        stats={[
          { label: t("Due now"), value: o.dueNow, hero: true, hint: o.dueNow === 0 && o.nextDueAt ? t("next {x}", { x: t.dueIn(o.nextDueAt, now) }) : undefined },
          { label: t("Due today"), value: o.dueToday, hint: o.days[1] ? t("{count} tomorrow", { count: o.days[1].count }) : undefined },
          {
            label: t("New today"),
            value: o.newAvailable,
            hint: o.newLeft === 0 ? t("every point learned") : t("{unlockedToday} of {dailyNewLimit} learned", { unlockedToday: o.unlockedToday, dailyNewLimit: o.settings.dailyNewLimit }),
          },
          { label: t("Learned"), value: o.learnedCount, hint: t("{newLeft} to go", { newLeft: o.newLeft }) },
        ]}
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {DECKS.map((d) => {
          const c = o.decks.find((x) => x.deckId === d.id)!;
          return <DeckCard key={d.id} deck={d} total={c.total} learned={c.total - c.unlearned} canLearn={o.newAvailable > 0 && c.unlearned > 0} />;
        })}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-surface px-4 py-3">
        <p className="text-sm text-muted-foreground">
          {rich(t("<s>Contrasts.</s> あげる or くれる? は or が? Drill the pairs that get mixed up."), {
            s: (c) => <span className="font-medium text-foreground">{c}</span>,
          })}
        </p>
        <Button size="sm" variant="outline" nativeButton={false} render={<Link href="/grammar/contrast" />}>
          {t("Practice contrasts")}
        </Button>
      </div>

      {o.weakCount > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-surface px-4 py-3">
          <p className="text-sm text-muted-foreground">
            {rich(t("<s>{n} trouble spot.</s> Points you keep missing. Practice them now without touching your schedule.|<s>{n} trouble spots.</s> Points you keep missing. Practice them now without touching your schedule.", { n: o.weakCount }), {
              s: (c) => <span className="font-medium text-foreground">{c}</span>,
            })}
          </p>
          <Button size="sm" variant="outline" nativeButton={false} render={<Link href="/grammar/practice" prefetch={false} />}>
            {t("Practice trouble spots")}
          </Button>
        </div>
      )}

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
        {t("Grammar reviews are study, not immersion: they don't log time or earn XP, which stays a measure of hours spent in real Japanese.")}
      </p>
    </div>
  );
}
