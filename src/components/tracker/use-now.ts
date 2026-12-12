"use client";

import { useSyncExternalStore } from "react";

/**
 * The current time, re-rendered every `stepMs`, and null during SSR and hydration so
 * server and client never disagree about "now". Snapshots are rounded to the step so
 * repeated reads within one step return the same value (useSyncExternalStore requires it).
 */
export function useNow(stepMs = 30_000): Date | null {
  const ms = useSyncExternalStore(
    (notify) => {
      const id = setInterval(notify, Math.min(stepMs, 1000 * 15));
      return () => clearInterval(id);
    },
    () => Math.floor(Date.now() / stepMs) * stepMs,
    () => null,
  );
  return ms == null ? null : new Date(ms);
}
