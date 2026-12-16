"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Play } from "lucide-react";
import { toast } from "sonner";
import { startTimer } from "@/actions/sessions";
import { useT } from "@/lib/i18n/client";
import { JA_COUNTERS } from "@/lib/i18n";
import { MEDIA_TYPE_META, unitLabel } from "@/lib/media";
import { mediaPath } from "@/lib/title-path";
import { cn } from "@/lib/utils";
import { Poster } from "@/components/media/poster";
import type { ActiveTimerView } from "@/components/timer/timer-card";
import type { RecentPick } from "./types";

function isRunning(pick: RecentPick, timer: ActiveTimerView | null) {
  if (!timer) return false;
  if (pick.mediaItemId) return timer.mediaItemId === pick.mediaItemId;
  return !timer.mediaItemId && timer.mediaType === pick.mediaType && (timer.label ?? "").toLowerCase() === (pick.label ?? "").toLowerCase();
}

/**
 * Media-first "Currently immersing" shelf on the dashboard: library titles show as
 * crisp 2:3 posters with a bottom vermillion progress line and a 1-click ▶ timer button;
 * free-text labels sit cleanly below as quick chips.
 */
export function ContinueShelf({ picks, timer }: { picks: RecentPick[]; timer: ActiveTimerView | null }) {
  const router = useRouter();
  const t = useT();
  const [pending, startTransition] = useTransition();
  const [startingKey, setStartingKey] = useState<string | null>(null);
  if (picks.length === 0) return null;

  const mediaPicks = picks.filter((p) => p.mediaItemId !== null);
  const labelPicks = picks.filter((p) => p.mediaItemId === null);

  function start(pick: RecentPick) {
    setStartingKey(pick.key);
    startTransition(async () => {
      const res = await startTimer({ mediaItemId: pick.mediaItemId, mediaType: pick.mediaType, label: pick.mediaItemId ? null : pick.label });
      if (!res.ok) toast.error(t(res.error));
      else {
        if (res.data.savedPrevious) toast(t("Saved the timer that was running"));
        toast.success(t("Timer started · {what}", { what: pick.title }));
      }
      router.refresh();
      setStartingKey(null);
    });
  }

  return (
    <section aria-labelledby="continue-shelf" className="grid gap-3">
      <div className="flex items-baseline justify-between gap-2">
        <div className="flex items-baseline gap-2.5">
          <h2 id="continue-shelf" className="text-xl font-semibold tracking-tight text-foreground">
            {t("Currently immersing")}
          </h2>
          {mediaPicks.length > 0 && (
            <span className="font-mono text-xs text-muted-foreground tabular-nums">{Math.min(mediaPicks.length, 10)}</span>
          )}
        </div>
        <Link href="/library?status=active" className="text-xs font-medium text-primary hover:underline hover:underline-offset-4">
          {t("Full library →")}
        </Link>
      </div>

      {mediaPicks.length > 0 && (
        <div className="no-scrollbar -mx-4 flex gap-4 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0">
          {mediaPicks.slice(0, 10).map((p) => {
            const running = isRunning(p, timer);
            const hasTotal = Boolean(p.totalAmount && p.totalUnit && p.totalUnit === p.progressUnit);
            const pct = hasTotal && p.progress != null ? Math.min(100, (p.progress / p.totalAmount!) * 100) : null;
            const progressLine =
              p.progressUnit && ((p.progress ?? 0) > 0 || hasTotal)
                ? `${t.compact(p.progress ?? 0)}${hasTotal ? ` / ${t.compact(p.totalAmount!)}` : ""}${t.locale === "ja" ? JA_COUNTERS[p.progressUnit] : ` ${unitLabel(p.progressUnit, hasTotal ? p.totalAmount! : (p.progress ?? 0))}`}`
                : t(MEDIA_TYPE_META[p.mediaType].label);

            return (
              <div key={p.key} className="group relative w-[130px] shrink-0 sm:w-[142px]">
                <div className="relative">
                  <Link href={mediaPath({ id: p.mediaItemId!, slug: p.slug })} className="block">
                    <Poster src={p.coverUrl} title={p.title} type={p.mediaType} sizes="142px" />
                  </Link>
                  {pct != null && (
                    <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[3px] overflow-hidden rounded-b-md bg-surface-2">
                      <div className="h-full bg-primary" style={{ width: `${pct}%` }} />
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => start(p)}
                    disabled={pending || running}
                    aria-label={running ? t("{title} is running", { title: p.title }) : t("Start timer for {title}", { title: p.title })}
                    title={running ? t("Timer running") : t("Start timer")}
                    className={cn(
                      "absolute right-1.5 bottom-2 flex size-8 items-center justify-center rounded-full shadow-md transition-all",
                      running
                        ? "bg-primary text-primary-foreground"
                        : "bg-background/92 text-foreground opacity-90 hover:scale-105 hover:bg-primary hover:text-primary-foreground sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100",
                      startingKey === p.key && "animate-pulse",
                    )}
                  >
                    <Play className="size-3.5 translate-x-px fill-current" />
                  </button>
                </div>
                <Link
                  href={mediaPath({ id: p.mediaItemId!, slug: p.slug })}
                  className="mt-1.5 line-clamp-2 block text-[13px] leading-snug font-semibold text-foreground hover:text-primary"
                  lang={/[\u3040-\u30ff\u4e00-\u9fff]/.test(p.title) ? "ja" : undefined}
                >
                  {p.title}
                </Link>
                <p className={cn("truncate text-xs", running ? "font-medium text-primary" : "text-muted-foreground")}>
                  {running ? t("Running now") : progressLine}
                </p>
              </div>
            );
          })}
        </div>
      )}

      {labelPicks.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          {labelPicks.slice(0, 6).map((p) => {
            const running = isRunning(p, timer);
            return (
              <button
                key={p.key}
                type="button"
                onClick={() => start(p)}
                disabled={pending || running}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-md border bg-surface px-3 py-1 text-xs font-medium transition-colors",
                  running ? "border-primary/60 text-primary" : "border-border text-muted-foreground hover:border-line-strong hover:text-foreground",
                )}
              >
                <Play className="size-3 fill-current" />
                <span className="max-w-44 truncate">{p.title}</span>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
