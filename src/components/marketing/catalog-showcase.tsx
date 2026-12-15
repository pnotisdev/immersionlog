"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowRight } from "lucide-react";
import type { MediaType } from "@/db/schema";
import { formatCompact } from "@/lib/format";
import { MEDIA_TYPE_META } from "@/lib/media";
import { cn } from "@/lib/utils";
import { Poster } from "@/components/media/poster";

export interface ShowcaseTitle {
  id: string;
  href: string;
  title: string;
  titleNative: string | null;
  type: MediaType;
  coverUrl: string | null;
  difficulty: number | null;
  characterCount: number | null;
  learners: number;
}

const FILTER_TYPES: MediaType[] = ["anime", "visual_novel", "manga", "light_novel", "book"];

type LevelBand = "all" | "beginner" | "intermediate" | "advanced";

const LEVEL_BANDS: { id: LevelBand; label: string }[] = [
  { id: "all", label: "All levels" },
  { id: "beginner", label: "Beginner (≤2.2)" },
  { id: "intermediate", label: "Intermediate (2.2–3.4)" },
  { id: "advanced", label: "Advanced (3.4+)" },
];

function matchesLevel(difficulty: number | null, band: LevelBand): boolean {
  if (band === "all") return true;
  if (difficulty == null) return false;
  if (band === "beginner") return difficulty <= 2.2;
  if (band === "intermediate") return difficulty > 2.2 && difficulty <= 3.4;
  return difficulty > 3.4;
}

export function CatalogShowcase({ items }: { items: ShowcaseTitle[] }) {
  const [selectedType, setSelectedType] = useState<MediaType | "all">("all");
  const [levelBand, setLevelBand] = useState<LevelBand>("all");

  const availableTypes = FILTER_TYPES.filter((t) => items.some((i) => i.type === t));
  const byType = selectedType === "all" ? items : items.filter((i) => i.type === selectedType);
  const byLevel = byType.filter((i) => matchesLevel(i.difficulty, levelBand));
  const filtered = byLevel.slice(0, 12);

  if (items.length < 4) return null;

  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <nav aria-label="Filter by medium" className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setSelectedType("all")}
              className={cn(
                "rounded-md border px-2.5 py-1 font-medium transition-colors",
                selectedType === "all"
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border bg-surface text-muted-foreground hover:text-foreground",
              )}
            >
              All
            </button>
            {availableTypes.map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setSelectedType(selectedType === t ? "all" : t)}
                className={cn(
                  "rounded-md border px-2.5 py-1 font-medium transition-colors",
                  selectedType === t
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-surface text-muted-foreground hover:text-foreground",
                )}
              >
                {MEDIA_TYPE_META[t].label}
              </button>
            ))}
          </nav>

          <span className="mx-1 hidden h-4 w-px bg-border sm:inline-block" aria-hidden />

          <nav aria-label="Filter by difficulty level" className="flex flex-wrap gap-1.5">
            {LEVEL_BANDS.map((b) => (
              <button
                key={b.id}
                type="button"
                onClick={() => setLevelBand(b.id)}
                className={cn(
                  "rounded-md border px-2.5 py-1 transition-colors",
                  levelBand === b.id
                    ? "border-primary/50 bg-accent font-medium text-accent-foreground"
                    : "border-border/80 text-muted-foreground hover:text-foreground",
                )}
              >
                {b.label}
              </button>
            ))}
          </nav>
        </div>

        <Link
          href={selectedType === "all" ? "/titles" : `/titles?type=${selectedType}`}
          className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline hover:underline-offset-4"
        >
          Browse full catalog <ArrowRight className="size-3.5" />
        </Link>
      </div>

      {filtered.length > 0 ? (
        <ul className="grid grid-cols-3 gap-x-3.5 gap-y-5 sm:grid-cols-4 md:grid-cols-6 sm:gap-x-4">
          {filtered.map((item) => {
            const meta = [
              item.difficulty != null ? `${item.difficulty.toFixed(1)}/5` : null,
              item.characterCount != null ? `${formatCompact(item.characterCount)} chars` : null,
              item.difficulty == null && item.characterCount == null ? MEDIA_TYPE_META[item.type].label : null,
            ]
              .filter(Boolean)
              .join(" · ");

            return (
              <li key={item.id}>
                <Link href={item.href} className="group grid gap-1.5">
                  <Poster
                    src={item.coverUrl}
                    title={item.title}
                    type={item.type}
                    sizes="(max-width: 640px) 33vw, 180px"
                  />
                  <span className="line-clamp-2 text-[13px] leading-snug font-semibold text-foreground group-hover:text-primary">
                    {item.title}
                  </span>
                  {meta && <span className="truncate text-[11px] font-medium text-muted-foreground tabular-nums">{meta}</span>}
                </Link>
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="flex items-center justify-between rounded-md border border-border bg-surface px-4 py-6 text-sm text-muted-foreground">
          <span>No sample titles in this difficulty band.</span>
          <button
            type="button"
            onClick={() => setLevelBand("all")}
            className="font-medium text-primary hover:underline"
          >
            Show all levels
          </button>
        </div>
      )}
    </div>
  );
}
