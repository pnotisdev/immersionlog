"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Play } from "lucide-react";
import { toast } from "sonner";
import { startTimer } from "@/actions/sessions";
import { MEDIA_TYPE_META } from "@/lib/media";
import { cn } from "@/lib/utils";
import { Thumb } from "@/components/media/poster";
import type { ActiveTimerView } from "@/components/timer/timer-card";
import type { RecentPick } from "./types";

function isRunning(pick: RecentPick, timer: ActiveTimerView | null) {
  if (!timer) return false;
  if (pick.mediaItemId) return timer.mediaItemId === pick.mediaItemId;
  return !timer.mediaItemId && timer.mediaType === pick.mediaType && (timer.label ?? "").toLowerCase() === (pick.label ?? "").toLowerCase();
}

/**
 * The last few distinct things you logged, each one click from a running timer: the
 * "same as yesterday" case shouldn't need typing. A timer that's already running is
 * saved by startTimer before the new one starts.
 */
export function RecentStarts({ picks, timer }: { picks: RecentPick[]; timer: ActiveTimerView | null }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [startingKey, setStartingKey] = useState<string | null>(null);
  if (picks.length === 0) return null;

  function start(pick: RecentPick) {
    setStartingKey(pick.key);
    startTransition(async () => {
      const res = await startTimer({ mediaItemId: pick.mediaItemId, mediaType: pick.mediaType, label: pick.mediaItemId ? null : pick.label });
      if (!res.ok) toast.error(res.error);
      else {
        if (res.data.savedPrevious) toast("Saved the timer that was running");
        toast.success(`Timer started · ${pick.title}`);
      }
      router.refresh();
      setStartingKey(null);
    });
  }

  return (
    <section aria-labelledby="recent-starts" className="grid gap-2">
      <h2 id="recent-starts" className="text-xs font-medium text-muted-foreground">
        Jump back in
      </h2>
      {/* One row: three picks, or six on a wide screen. */}
      <ul className="grid grid-cols-1 gap-2 sm:grid-cols-3 2xl:grid-cols-6 max-2xl:[&>li:nth-child(n+4)]:hidden">
        {picks.slice(0, 6).map((p) => {
          const running = isRunning(p, timer);
          return (
            <li key={p.key} className="min-w-0">
              <button
                type="button"
                onClick={() => start(p)}
                disabled={pending || running}
                title={running ? `${p.title} is running` : `Start a timer for ${p.title}`}
                className={cn(
                  "group flex w-full items-center gap-2.5 rounded-lg border bg-surface p-1.5 pr-2 text-left shadow-xs transition-colors dark:shadow-none",
                  running ? "border-primary/40" : "border-border hover:border-line-strong",
                  pending && startingKey !== p.key && "opacity-60",
                )}
              >
                <Thumb src={p.coverUrl} title={p.title} size="sm" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-medium" lang={/[぀-ヿ一-龯]/.test(p.title) ? "ja" : undefined}>
                    {p.title}
                  </span>
                  <span className="block truncate text-[11px] text-muted-foreground">{running ? "Running" : MEDIA_TYPE_META[p.mediaType].label}</span>
                </span>
                <span
                  aria-hidden
                  className={cn(
                    "flex size-7 shrink-0 items-center justify-center rounded-full transition-colors",
                    running
                      ? "bg-primary/10 text-primary"
                      : "bg-muted text-muted-foreground group-hover:bg-primary group-hover:text-primary-foreground",
                    startingKey === p.key && "animate-pulse",
                  )}
                >
                  <Play className="size-3 fill-current" />
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
