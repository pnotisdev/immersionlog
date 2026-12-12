"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { formatClock } from "@/lib/format";
import { type TimerClock, useElapsed } from "@/components/timer/use-elapsed";

// Our prefix on document.title, so it can be swapped every tick and removed on stop.
const PREFIX = /^(?:▶|❚❚) [\d:]+ · /;

/** A running timer's clock in the tab title, so it can be seen from other tabs. */
export function TimerTitle({ timer }: { timer: TimerClock | null }) {
  const elapsed = useElapsed(timer);
  const pathname = usePathname();
  const paused = timer?.pausedAt != null;

  useEffect(() => {
    if (!timer) return;
    // Next rewrites the title on navigation, so re-apply on every tick (and route change).
    document.title = `${paused ? "❚❚" : "▶"} ${formatClock(elapsed)} · ${document.title.replace(PREFIX, "")}`;
  }, [timer, paused, elapsed, pathname]);

  useEffect(() => {
    if (!timer) return;
    return () => {
      document.title = document.title.replace(PREFIX, "");
    };
  }, [timer]);

  return null;
}
