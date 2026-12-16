"use client";

import Link from "next/link";
import { useState, useSyncExternalStore } from "react";
import { Puzzle, X } from "lucide-react";
import { useT } from "@/lib/i18n/client";

const STORAGE_KEY = "il-tip-ext-v1";
const emptySubscribe = () => () => {};

function readShouldShow(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) !== "1";
  } catch {
    return false;
  }
}

/**
 * Subtle, dismissible one-line tip surfacing the browser extension on the dashboard
 * for members who have started logging.
 */
export function DashboardTip() {
  const t = useT();
  const [dismissed, setDismissed] = useState(false);
  const shouldShow = useSyncExternalStore(emptySubscribe, readShouldShow, () => false);

  if (dismissed || !shouldShow) return null;

  function dismiss() {
    setDismissed(true);
    try {
      localStorage.setItem(STORAGE_KEY, "1");
    } catch {
      /* ignore */
    }
  }

  return (
    <div className="flex items-center gap-3 rounded-xl border border-border bg-surface px-4 py-2.5 text-sm shadow-xs dark:shadow-none">
      <Puzzle className="size-4 shrink-0 text-primary" aria-hidden />
      <p className="min-w-0 flex-1 text-muted-foreground">
        {t("Track YouTube, anime streams and web reading in one click from your toolbar.")}{" "}
        <Link href="/settings#extension" className="font-medium text-primary underline-offset-4 hover:underline">
          {t("Get browser extension")}
        </Link>
      </p>
      <button
        type="button"
        onClick={dismiss}
        aria-label={t("Dismiss tip")}
        className="flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
      >
        <X className="size-3.5" />
      </button>
    </div>
  );
}
