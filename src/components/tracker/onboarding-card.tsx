"use client";

import Link from "next/link";
import { BookOpen, Clock, Compass, Target } from "lucide-react";

/**
 * First-run checklist shown on the dashboard when a member has 0 sessions logged.
 * Gives new signups three concrete actions instead of an empty dashed box.
 */
export function OnboardingCard() {
  function focusManualBar() {
    try {
      localStorage.setItem("il-entry-mode", "manual");
    } catch {
      /* ignore private-mode storage failures */
    }
    const manualBtn = document.querySelector<HTMLButtonElement>(
      '[aria-label="Entry mode"] [role="radio"][title*="Manual"]',
    );
    manualBtn?.click();
    const input = document.getElementById("entry-bar-input");
    input?.focus();
    input?.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  return (
    <div className="rounded-xl border border-border bg-surface p-5 sm:p-6">
      <h2 className="text-h3 font-semibold">Get started in a minute</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        Anything in Japanese counts: anime, manga, YouTube, podcasts, VNs or books.
      </p>

      <ol className="mt-5 grid gap-3 sm:grid-cols-3">
        <li className="flex flex-col rounded-lg border border-border bg-background/60 p-4">
          <div className="flex items-center gap-2 text-xs font-medium text-dim">
            <Clock className="size-3.5 text-primary" /> Step 1
          </div>
          <p className="mt-2 text-sm font-semibold">Log something you already did</p>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
            Watched an episode or a YouTube video earlier? Rough estimates are fine.
          </p>
          <div className="mt-auto flex flex-wrap items-center gap-3 pt-3 text-xs">
            <button
              type="button"
              onClick={focusManualBar}
              className="font-medium text-primary underline-offset-4 hover:underline"
            >
              Switch to Manual &amp; log
            </button>
            <Link href="/log/new" className="text-muted-foreground hover:text-foreground">
              Full form
            </Link>
          </div>
        </li>

        <li className="flex flex-col rounded-lg border border-border bg-background/60 p-4">
          <div className="flex items-center gap-2 text-xs font-medium text-dim">
            <Compass className="size-3.5 text-primary" /> Step 2
          </div>
          <p className="mt-2 text-sm font-semibold">Add titles you&apos;re on right now</p>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
            Pick trending anime, manga or VNs, or paste a store/AniList link.
          </p>
          <div className="mt-auto flex flex-wrap items-center gap-3 pt-3 text-xs">
            <Link href="/discover" className="font-medium text-primary underline-offset-4 hover:underline">
              Browse popular titles
            </Link>
            <Link href="/library?import=1" className="text-muted-foreground hover:text-foreground">
              Import AniList / MAL
            </Link>
          </div>
        </li>

        <li className="flex flex-col rounded-lg border border-border bg-background/60 p-4">
          <div className="flex items-center gap-2 text-xs font-medium text-dim">
            <Target className="size-3.5 text-primary" /> Step 3
          </div>
          <p className="mt-2 text-sm font-semibold">Set a gentle goal</p>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
            Try 30 minutes a day or 20 hours this month to track your pace.
          </p>
          <div className="mt-auto flex flex-wrap items-center gap-3 pt-3 text-xs">
            <Link href="/goals" className="font-medium text-primary underline-offset-4 hover:underline">
              Set a goal
            </Link>
            <Link href="/guide" className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground">
              <BookOpen className="size-3" /> Guide
            </Link>
          </div>
        </li>
      </ol>

      <p className="mt-4 text-xs text-muted-foreground">
        Tip: press <kbd className="rounded border border-border px-1 font-sans">N</kbd> on any page to track time, or{" "}
        <Link href="/settings#extension" className="underline underline-offset-4 hover:text-foreground">
          install the browser extension in Settings
        </Link>
        .
      </p>
    </div>
  );
}
