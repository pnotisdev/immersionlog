"use client";

import Link from "next/link";
import { useState } from "react";
import { formatDuration } from "@/lib/format";
import type { DifficultyInsights } from "@/lib/report-insights";
import { mediaPath } from "@/lib/title-path";
import { cn } from "@/lib/utils";

export function DifficultyProfile({ insights }: { insights: DifficultyInsights }) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const maxSec = Math.max(1, ...insights.bands.map((b) => b.seconds));
  const totalSec = Math.max(1, insights.totalTrackedSeconds);

  return (
    <div className="grid gap-5">
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
        <div>
          <p className="text-xs text-muted-foreground">Comfort zone (weighted)</p>
          <p className="mt-1 text-xl font-semibold tracking-tight tabular-nums">
            {insights.weightedAvgDifficulty != null ? `${insights.weightedAvgDifficulty.toFixed(2)} / 5` : "—"}
          </p>
          <p className="mt-0.5 text-xs text-dim">Across {formatDuration(insights.totalTrackedSeconds)} on Jiten-scored titles</p>
        </div>

        {insights.hardestTitle && (
          <div className="min-w-0">
            <p className="text-xs text-muted-foreground">Hardest tackled</p>
            <p className="mt-1 truncate text-base font-semibold">
              {insights.hardestTitle.mediaItemId ? (
                <Link
                  href={mediaPath({ id: insights.hardestTitle.mediaItemId, slug: insights.hardestTitle.slug })}
                  className="hover:text-primary"
                >
                  {insights.hardestTitle.title}
                </Link>
              ) : (
                insights.hardestTitle.title
              )}
            </p>
            <p className="mt-0.5 text-xs text-dim tabular-nums">
              Jiten {insights.hardestTitle.difficulty.toFixed(2)} / 5 · {formatDuration(insights.hardestTitle.seconds)}
            </p>
          </div>
        )}

        {insights.weightedSpeechSpeed != null && (
          <div>
            <p className="text-xs text-muted-foreground">Avg. spoken speed</p>
            <p className="mt-1 text-xl font-semibold tracking-tight tabular-nums">
              {insights.weightedSpeechSpeed} <span className="text-sm font-normal text-muted-foreground">mora/min</span>
            </p>
            <p className="mt-0.5 text-xs text-dim">Time-weighted dialogue pace</p>
          </div>
        )}
      </div>

      <div className="grid grid-cols-5 gap-2.5">
        {insights.bands.map((band, idx) => {
          const share = Math.round((band.seconds / totalSec) * 100);
          const heightPx = Math.max(band.seconds > 0 ? 8 : 2, Math.round((band.seconds / maxSec) * 76));
          const active = hoverIdx === idx;
          return (
            <div
              key={band.id}
              onMouseEnter={() => setHoverIdx(idx)}
              onMouseLeave={() => setHoverIdx(null)}
              className={cn(
                "flex flex-col items-center gap-1.5 rounded-lg px-1.5 py-2 transition-colors",
                active && "bg-surface-2/60",
              )}
              title={`${band.label}: ${formatDuration(band.seconds)} (${share}%) across ${band.titlesCount} ${band.titlesCount === 1 ? "title" : "titles"}`}
            >
              <span className="text-[11px] font-medium text-muted-foreground tabular-nums">
                {band.seconds > 0 ? `${share}%` : "—"}
              </span>
              <div className="flex h-20 w-full max-w-12 items-end rounded-sm bg-muted/40">
                <div
                  className={cn(
                    "w-full rounded-sm transition-all",
                    band.seconds === 0 ? "bg-muted-foreground/25" : "bg-[var(--viz-series)]",
                  )}
                  style={{ height: `${heightPx}px` }}
                />
              </div>
              <span className="text-[11px] font-medium text-foreground tabular-nums">{band.shortLabel}</span>
              <span className="text-[10px] text-dim tabular-nums">
                {band.seconds > 0 ? formatDuration(band.seconds) : "0m"}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
