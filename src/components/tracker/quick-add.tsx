"use client";

import { useEffect, useState, useTransition } from "react";
import { Loader2 } from "lucide-react";
import { loadTrackerData } from "@/actions/tracker";
import { useT } from "@/lib/i18n/client";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { EntryBar } from "./entry-bar";
import { QUICK_ADD_EVENT as EVENT } from "./quick-add-event";
import type { TrackerData } from "./types";

export { openQuickAdd } from "./quick-add-event";

const NO_SHORTCUT = ["/grammar/review", "/grammar/learn", "/grammar/practice", "/grammar/contrast", "/kanji/review", "/kanji/learn", "/tools/"];

function isTyping(el: EventTarget | null) {
  const t = el as HTMLElement | null;
  return !!t && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName) || t.closest("[role=dialog]") !== null);
}

/**
 * Mounted once in the app shell. Opens on openQuickAdd() or the N key. On the timer
 * page, where the entry bar is already on screen, N focuses that instead of opening a
 * second copy of it. Data loads when the dialog first opens.
 */
export function QuickAddHost({ timerRunning }: { timerRunning: boolean }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<TrackerData | null>(null);
  const [loading, startLoading] = useTransition();

  useEffect(() => {
    function show() {
      setOpen(true);
      startLoading(async () => setData(await loadTrackerData()));
    }
    function onKey(e: KeyboardEvent) {
      if (e.key !== "n" && e.key !== "N") return;
      if (e.metaKey || e.ctrlKey || e.altKey || isTyping(e.target)) return;
      // Review and quiz pages answer from the keyboard; a stray N mustn't pop a dialog mid-session.
      if (NO_SHORTCUT.some((p) => window.location.pathname.startsWith(p))) return;
      const bar = document.getElementById("entry-bar-input");
      e.preventDefault();
      if (bar) bar.focus();
      else show();
    }
    window.addEventListener(EVENT, show);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener(EVENT, show);
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {/* Anchored near the top rather than centred: suggestions and search results grow
          the dialog downwards, and a centred one would jump on every keystroke. */}
      <DialogContent className="sm:top-[12vh] sm:max-w-lg sm:translate-y-0">
        <DialogHeader>
          <DialogTitle>{t("Track immersion")}</DialogTitle>
          <DialogDescription>
            {timerRunning
              ? t("A timer is running, so this adds time you already spent.")
              : t("Start a timer for what you're about to do, or add time you already spent.")}
          </DialogDescription>
        </DialogHeader>
        {data ? (
          <EntryBar data={data} timer={null} variant="stacked" manualOnly={timerRunning} autoFocus onDone={() => setOpen(false)} />
        ) : (
          <div className="flex h-40 items-center justify-center text-muted-foreground">
            {loading && <Loader2 className="size-5 animate-spin" aria-label={t("Loading")} />}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
