import type { Metadata } from "next";
import { getT } from "@/lib/i18n/server";
import { requireUser } from "@/lib/session";
import { getTrackerData } from "@/lib/tracker-data";
import { getActiveTimer } from "@/lib/queries";
import { NewLogForm } from "@/components/sessions/new-log-form";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())("Log immersion") };
}

/** A page of its own for logging time (old links, home-screen shortcuts): the entry bar, as a form. */
export default async function NewLogPage() {
  const user = await requireUser();
  const t = await getT();
  const [data, timer] = await Promise.all([getTrackerData(user.id, user.timezone ?? "UTC").then(t.titles), getActiveTimer(user.id)]);
  return (
    <div className="mx-auto grid max-w-lg gap-6">
      <div>
        <h1 className="text-h1 font-semibold">{t("Track immersion")}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{t("Time something now, or add time you already spent.")}</p>
      </div>
      <div className="rounded-xl border border-border bg-surface p-4 shadow-xs sm:p-5 dark:shadow-none">
        <NewLogForm data={data} timerRunning={timer != null} />
      </div>
    </div>
  );
}
