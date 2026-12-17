import type { Metadata } from "next";
import { Suspense } from "react";
import { Download } from "lucide-react";
import { getT } from "@/lib/i18n/server";
import { dayKey } from "@/lib/dates";
import { getSessionsInRange } from "@/lib/queries";
import { categoryOf, parseCategory } from "@/lib/categories";
import { resolveRange } from "@/lib/range-params";
import { requireUser } from "@/lib/session";
import { getLibraryPicks } from "@/lib/view-models";
import { RangeBar } from "@/components/reports/range-bar";
import { toSessionView } from "@/components/sessions/types";
import { DetailedList } from "@/components/tracker/detailed-list";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())("Detailed report") };
}

function str(v: string | string[] | undefined) {
  return Array.isArray(v) ? v[0] : v;
}

/** Reports → Detailed: every entry in the chosen period, editable in place, with a CSV export. */
export default async function DetailedReportPage(props: PageProps<"/log">) {
  const t = await getT();
  const user = await requireUser();
  const tz = user.timezone ?? "UTC";
  const sp = await props.searchParams;
  const now = new Date();
  const range = resolveRange({ range: str(sp.range), from: str(sp.from), to: str(sp.to), offset: str(sp.offset) }, tz, "week", now, t.locale);

  const [picks, sessions] = t.titles(await Promise.all([getLibraryPicks(user.id), getSessionsInRange(user.id, range.from, range.to)]));
  const category = parseCategory(str(sp.cat));
  const filtered = category ? sessions.filter((s) => categoryOf(s.mediaType) === category) : sessions;

  return (
    <div className="grid gap-6">
      <Suspense>
        <RangeBar
          view="detailed"
          preset={range.preset}
          offset={range.offset}
          steppable={range.steppable}
          label={t(range.label)}
          from={range.fromKey}
          to={range.toKey}
          category={category}
        />
      </Suspense>

      <DetailedList
        sessions={filtered.map(toSessionView)}
        entries={picks}
        tz={tz}
        todayKey={dayKey(now, tz)}
        groupByWeek={range.preset !== "today"}
        initialQuery={str(sp.q)?.slice(0, 100) ?? ""}
        allTimeHref={range.preset === "all" ? undefined : `/log?range=all${category ? `&cat=${category}` : ""}`}
      />
      <a
        href="/api/account/export/sessions.csv"
        className="inline-flex h-8 items-center gap-1.5 justify-self-start rounded-md border border-border bg-surface px-3 text-xs font-medium transition-colors hover:bg-muted"
      >
        <Download className="size-3.5" /> {t("Export all entries as CSV")}
      </a>
    </div>
  );
}
