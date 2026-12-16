"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { BookOpen, Clock, Compass, Loader2, Play, Target } from "lucide-react";
import { toast } from "sonner";
import { createSession } from "@/actions/sessions";
import type { MediaType, Unit } from "@/db/schema";
import type { LibraryPick } from "@/components/library/types";
import { useT } from "@/lib/i18n/client";
import { rich } from "@/lib/i18n/rich";
import type { Translate } from "@/lib/i18n";
import { Mascot } from "@/components/layout/mascot";

interface QuickPreset {
  id: string;
  label: string;
  mediaType: MediaType;
  sessionLabel: string;
  durationSeconds: number;
  amount?: number;
  amountUnit?: Unit;
}

const STARTER_PRESETS: QuickPreset[] = [
  { id: "yt-15", label: "YouTube", mediaType: "youtube", sessionLabel: "YouTube in Japanese", durationSeconds: 900 },
  {
    id: "anime-ep",
    label: "Anime",
    mediaType: "anime",
    sessionLabel: "Anime episode",
    durationSeconds: 1440,
    amount: 1,
    amountUnit: "episodes",
  },
  { id: "manga-15", label: "Manga", mediaType: "manga", sessionLabel: "Manga reading", durationSeconds: 900 },
  { id: "podcast-20", label: "Podcast", mediaType: "podcast", sessionLabel: "Japanese podcast", durationSeconds: 1200 },
];

/** "24m · 1 ep" */
function chipMeta(t: Translate, item: { durationSeconds: number; amount?: number }): string {
  return t.duration(item.durationSeconds) + (item.amount ? ` · ${t("{n} ep|{n} eps", { n: item.amount })}` : "");
}

function libraryQuickItems(entries: LibraryPick[]): Array<{
  id: string;
  entry: LibraryPick;
  durationSeconds: number;
  amount?: number;
  amountUnit?: Unit;
}> {
  const rank = (status: LibraryPick["status"]) => (status === "active" ? 0 : status === "planning" ? 1 : 2);
  return [...entries]
    .sort((a, b) => rank(a.status) - rank(b.status))
    .slice(0, 3)
    .map((entry) => {
      if (entry.type === "anime") {
        const mins = Math.min(180, Math.max(5, entry.episodeMinutes ?? 24));
        return {
          id: `lib-${entry.mediaItemId}`,
          entry,
          durationSeconds: mins * 60,
          amount: 1,
          amountUnit: "episodes",
        };
      }
      return {
        id: `lib-${entry.mediaItemId}`,
        entry,
        durationSeconds: 1200,
      };
    });
}

/**
 * First-run checklist shown on the dashboard when a member has 0 sessions logged.
 * Combines 1-click quick-log actions (from their library or general media) with
 * three concrete onboarding steps alongside the study cat companion.
 */
export function OnboardingCard({ entries = [] }: { entries?: LibraryPick[] }) {
  const router = useRouter();
  const t = useT();
  const [pending, startTransition] = useTransition();
  const [activeChip, setActiveChip] = useState<string | null>(null);
  const libraryChips = libraryQuickItems(entries);

  function quickLog(
    chipId: string,
    payload: {
      mediaItemId?: string | null;
      mediaType: MediaType;
      label?: string | null;
      durationSeconds: number;
      amount?: number;
      amountUnit?: Unit;
    },
  ) {
    setActiveChip(chipId);
    startTransition(async () => {
      const startedAt = new Date(Date.now() - payload.durationSeconds * 1000).toISOString();
      const res = await createSession({
        mediaItemId: payload.mediaItemId ?? undefined,
        mediaType: payload.mediaType,
        label: payload.label ?? undefined,
        startedAt,
        durationSeconds: payload.durationSeconds,
        amount: payload.amount ?? undefined,
        amountUnit: payload.amountUnit ?? undefined,
      });
      setActiveChip(null);
      if (!res.ok) {
        toast.error(t(res.error));
        return;
      }
      toast.success(t("First session logged — your journal is live"));
      router.refresh();
    });
  }

  function focusManualBar() {
    try {
      localStorage.setItem("il-entry-mode", "manual");
    } catch {
      /* ignore private-mode storage failures */
    }
    const manualBtn = document.querySelector<HTMLButtonElement>(
      '[data-entry-mode="manual"]',
    );
    manualBtn?.click();
    const input = document.getElementById("entry-bar-input");
    input?.focus();
    input?.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  return (
    <div className="grid gap-5 py-2">
      <div className="flex flex-wrap items-center gap-4">
        <Mascot size={80} />
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-foreground">{t("Start your study journal")}</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {t("Anything in Japanese counts: anime, manga, YouTube, podcasts, VNs or books.")}
          </p>
        </div>
      </div>

      {/* Quick-start: 1-click first session log to overcome Day-1 blank-slate friction */}
      <div className="grid gap-3 border-t border-border pt-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <p className="text-xs font-medium text-foreground">{t("Quick-start: log your first session in one click")}</p>
          <span className="text-xs text-muted-foreground">{t("You can edit or remove it anytime")}</span>
        </div>

        {libraryChips.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            {libraryChips.map((item) => (
              <button
                key={item.id}
                type="button"
                disabled={pending}
                onClick={() =>
                  quickLog(item.id, {
                    mediaItemId: item.entry.mediaItemId,
                    mediaType: item.entry.type,
                    durationSeconds: item.durationSeconds,
                    amount: item.amount,
                    amountUnit: item.amountUnit,
                  })
                }
                className="inline-flex h-8 max-w-full items-center gap-2 rounded-sm border border-line-strong bg-surface px-3 text-xs font-medium text-foreground transition-colors hover:border-primary hover:text-primary disabled:opacity-50"
              >
                {activeChip === item.id ? <Loader2 className="size-3 shrink-0 animate-spin text-primary" /> : <Play className="size-3 shrink-0 text-primary" />}
                <span className="truncate">{item.entry.title}</span>
                <span className="shrink-0 text-muted-foreground tabular-nums">{chipMeta(t, item)}</span>
              </button>
            ))}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          {libraryChips.length > 0 && <span className="text-xs text-muted-foreground">{t("Or quick log:")}</span>}
          {STARTER_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              disabled={pending}
              onClick={() =>
                quickLog(preset.id, {
                  mediaType: preset.mediaType,
                  label: t(preset.sessionLabel),
                  durationSeconds: preset.durationSeconds,
                  amount: preset.amount,
                  amountUnit: preset.amountUnit,
                })
              }
              className="inline-flex h-8 items-center gap-1.5 rounded-sm border border-border bg-surface px-3 text-xs font-medium text-foreground transition-colors hover:border-primary hover:text-primary disabled:opacity-50"
            >
              {activeChip === preset.id ? <Loader2 className="size-3 animate-spin text-primary" /> : <Play className="size-3 text-primary" />}
              <span>{t(preset.label)}</span>
              <span className="text-muted-foreground tabular-nums">· {chipMeta(t, preset)}</span>
            </button>
          ))}
        </div>
      </div>

      <ol className="grid divide-y divide-border border-y border-border sm:grid-cols-3 sm:divide-x sm:divide-y-0">
        <li className="flex flex-col py-4 sm:pr-5">
          <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
            <Clock className="size-3.5 text-primary" /> {t("Step {n}", { n: 1 })}
          </div>
          <p className="mt-2 text-sm font-semibold text-foreground">{t("Log something you already did")}</p>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
            {t("Watched an episode or a YouTube video earlier? Rough estimates are fine.")}
          </p>
          <div className="mt-auto flex flex-wrap items-center gap-3 pt-3 text-xs">
            <button
              type="button"
              onClick={focusManualBar}
              className="font-medium text-primary underline-offset-4 hover:underline"
            >
              {t("Switch to Manual & log")}
            </button>
            <Link href="/log/new" className="text-muted-foreground hover:text-foreground">
              {t("Full form")}
            </Link>
          </div>
        </li>

        <li className="flex flex-col py-4 sm:px-5">
          <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
            <Compass className="size-3.5 text-primary" /> {t("Step {n}", { n: 2 })}
          </div>
          <p className="mt-2 text-sm font-semibold text-foreground">{t("Add titles you're on right now")}</p>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
            {t("Pick trending anime, manga or VNs, or bring your existing lists over in seconds.")}
          </p>
          <div className="mt-auto flex flex-wrap items-center gap-3 pt-3 text-xs">
            <Link href="/discover" className="font-medium text-primary underline-offset-4 hover:underline">
              {t("Browse popular titles")}
            </Link>
            <Link href="/library?import=1" className="font-medium text-primary underline-offset-4 hover:underline">
              {t("Import AniList / MAL / VNDB")}
            </Link>
          </div>
        </li>

        <li className="flex flex-col py-4 sm:pl-5">
          <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
            <Target className="size-3.5 text-primary" /> {t("Step {n}", { n: 3 })}
          </div>
          <p className="mt-2 text-sm font-semibold text-foreground">{t("Set a gentle goal")}</p>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
            {t("Try 30 minutes a day or 20 hours this month to track your pace.")}
          </p>
          <div className="mt-auto flex flex-wrap items-center gap-3 pt-3 text-xs">
            <Link href="/goals" className="font-medium text-primary underline-offset-4 hover:underline">
              {t("Set a goal")}
            </Link>
            <Link href="/guide" className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground">
              <BookOpen className="size-3" /> {t("Guide")}
            </Link>
          </div>
        </li>
      </ol>

      <p className="text-xs text-muted-foreground">
        {rich(t("Tip: press <k>N</k> on any page to track time, or <a>install the browser extension in Settings</a>."), {
          k: (c) => <kbd className="rounded border border-border px-1 font-sans">{c}</kbd>,
          a: (c) => (
            <Link href="/settings#extension" className="underline underline-offset-4 hover:text-foreground">
              {c}
            </Link>
          ),
        })}
      </p>
    </div>
  );
}
