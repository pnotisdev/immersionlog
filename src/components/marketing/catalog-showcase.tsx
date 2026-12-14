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

export function CatalogShowcase({ items }: { items: ShowcaseTitle[] }) {
  const [selectedType, setSelectedType] = useState<MediaType | "all">("all");

  const availableTypes = FILTER_TYPES.filter((t) => items.some((i) => i.type === t));
  const filtered = (selectedType === "all" ? items : items.filter((i) => i.type === selectedType)).slice(0, 12);

  if (items.length < 4) return null;

  return (
    <section className="border-t border-border/70">
      <div className="mx-auto w-full max-w-[1160px] px-5 py-14 sm:px-8 sm:py-16">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-medium text-dim" lang="ja">
              みんなの記録 · Community catalog
            </p>
            <h2 className="mt-1 text-2xl font-semibold tracking-tight sm:text-[1.75rem]">
              Tracked by learners right now
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <nav aria-label="Filter showcase by medium" className="flex flex-wrap gap-1.5 text-xs">
              <button
                type="button"
                onClick={() => setSelectedType("all")}
                className={cn(
                  "rounded-full border px-3 py-1 transition-colors",
                  selectedType === "all"
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border text-muted-foreground hover:text-foreground",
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
                    "rounded-full border px-3 py-1 transition-colors",
                    selectedType === t
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border text-muted-foreground hover:text-foreground",
                  )}
                >
                  {MEDIA_TYPE_META[t].label}
                </button>
              ))}
            </nav>

            <Link
              href={selectedType === "all" ? "/titles" : `/titles?type=${selectedType}`}
              className="ml-2 inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline hover:underline-offset-4"
            >
              Browse all <ArrowRight className="size-3.5" />
            </Link>
          </div>
        </div>

        <ul className="mt-7 grid grid-cols-3 gap-x-3.5 gap-y-6 sm:grid-cols-4 md:grid-cols-6 sm:gap-x-4">
          {filtered.map((item) => {
            const meta = [
              item.difficulty != null ? `${item.difficulty.toFixed(1)}/5` : null,
              item.characterCount != null ? `${formatCompact(item.characterCount)} chars` : null,
              item.difficulty == null && item.characterCount == null
                ? item.learners > 0
                  ? `${item.learners} ${item.learners === 1 ? "learner" : "learners"}`
                  : MEDIA_TYPE_META[item.type].label
                : null,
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
                  <span className="line-clamp-2 text-[13px] leading-snug font-semibold group-hover:text-primary">
                    {item.title}
                  </span>
                  {meta && <span className="truncate text-[11px] text-dim tabular-nums">{meta}</span>}
                </Link>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
