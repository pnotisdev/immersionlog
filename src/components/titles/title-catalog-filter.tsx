"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { Search, X } from "lucide-react";
import type { MediaType } from "@/db/schema";
import { Poster } from "@/components/media/poster";
import { Input } from "@/components/ui/input";

export interface CatalogTitleGroup {
  type: MediaType;
  label: string;
  items: {
    id: string;
    href: string;
    title: string;
    titleNative: string | null;
    coverUrl: string | null;
    summaryLine: string;
    difficulty: number | null;
    characterCount: number | null;
    learners: number;
  }[];
}

const LEVEL_FILTERS = [
  { id: "", label: "All levels" },
  { id: "beginner", label: "Beginner (≤1.8)" },
  { id: "intermediate", label: "Intermediate (1.8–3.0)" },
  { id: "advanced", label: "Advanced (3.0+)" },
] as const;

const SORT_OPTIONS = [
  { id: "", label: "Most tracked" },
  { id: "easiest", label: "Easiest first" },
  { id: "hardest", label: "Hardest first" },
  { id: "shortest", label: "Shortest first" },
] as const;

function matchesLevel(d: number | null, level: string): boolean {
  if (!level) return true;
  if (d == null) return false;
  if (level === "beginner") return d <= 1.8;
  if (level === "intermediate") return d > 1.8 && d <= 3.0;
  if (level === "advanced") return d > 3.0;
  return true;
}

export function TitleCatalogFilter({ groups }: { groups: CatalogTitleGroup[] }) {
  const sp = useSearchParams();
  const router = useRouter();
  const spQ = sp.get("q") ?? "";
  const selectedType = sp.get("type") ?? "";
  const selectedLevel = sp.get("level") ?? "";
  const sortBy = sp.get("sort") ?? "";
  const [draftQ, setDraftQ] = useState<string | null>(null);
  const q = draftQ ?? spQ;

  function syncUrl(nextQ: string, nextType: string, nextLevel: string, nextSort: string) {
    const params = new URLSearchParams();
    if (nextQ.trim()) params.set("q", nextQ.trim());
    if (nextType) params.set("type", nextType);
    if (nextLevel) params.set("level", nextLevel);
    if (nextSort) params.set("sort", nextSort);
    const qs = params.toString();
    router.replace(qs ? `/titles?${qs}` : "/titles", { scroll: false });
  }

  const needle = q.trim().toLowerCase();
  const visibleGroups = groups
    .filter((g) => !selectedType || g.type === selectedType)
    .map((g) => {
      const filtered = g.items.filter((item) => {
        const textOk =
          !needle ||
          item.title.toLowerCase().includes(needle) ||
          (item.titleNative?.toLowerCase().includes(needle) ?? false);
        return textOk && matchesLevel(item.difficulty, selectedLevel);
      });
      const sorted = [...filtered];
      if (sortBy === "easiest") {
        sorted.sort((a, b) => (a.difficulty ?? 99) - (b.difficulty ?? 99));
      } else if (sortBy === "hardest") {
        sorted.sort((a, b) => (b.difficulty ?? -1) - (a.difficulty ?? -1));
      } else if (sortBy === "shortest") {
        sorted.sort((a, b) => (a.characterCount ?? Number.MAX_SAFE_INTEGER) - (b.characterCount ?? Number.MAX_SAFE_INTEGER));
      }
      return { ...g, items: sorted };
    })
    .filter((g) => g.items.length > 0);

  return (
    <div className="grid gap-8">
      <div className="grid gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative min-w-60 flex-1 max-w-md">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              type="search"
              aria-label="Filter Japanese titles"
              placeholder="Filter titles (English or 日本語)…"
              value={q}
              onChange={(e) => {
                const v = e.target.value;
                setDraftQ(v);
                syncUrl(v, selectedType, selectedLevel, sortBy);
              }}
              className="pr-8 pl-9"
            />
            {q && (
              <button
                type="button"
                aria-label="Clear filter"
                onClick={() => {
                  setDraftQ("");
                  syncUrl("", selectedType, selectedLevel, sortBy);
                }}
                className="absolute top-1/2 right-2.5 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              >
                <X className="size-3.5" />
              </button>
            )}
          </div>

          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            <span>Sort</span>
            <select
              value={sortBy}
              onChange={(e) => {
                const v = e.target.value;
                syncUrl(q, selectedType, selectedLevel, v);
              }}
              className="h-9 rounded-sm border bg-surface px-2.5 text-sm text-foreground outline-none focus-visible:border-ring"
            >
              {SORT_OPTIONS.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        <nav aria-label="Filter by difficulty" className="flex flex-wrap gap-2 text-xs">
          {LEVEL_FILTERS.map((lv) => (
            <button
              key={lv.id || "all"}
              type="button"
              onClick={() => {
                const next = selectedLevel === lv.id ? "" : lv.id;
                syncUrl(q, selectedType, next, sortBy);
              }}
              className={`rounded-full border px-3 py-1 transition-colors ${
                selectedLevel === lv.id
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border text-muted-foreground hover:text-foreground"
              }`}
            >
              {lv.label}
            </button>
          ))}
        </nav>

        {groups.length > 1 && (
          <nav aria-label="Filter by medium" className="flex flex-wrap gap-2 text-xs">
            <button
              type="button"
              onClick={() => {
                syncUrl(q, "", selectedLevel, sortBy);
              }}
              className={`rounded-full border px-3 py-1 transition-colors ${
                selectedType === ""
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border text-muted-foreground hover:text-foreground"
              }`}
            >
              All ({groups.reduce((sum, g) => sum + g.items.length, 0)})
            </button>
            {groups.map((g) => (
              <button
                key={g.type}
                type="button"
                onClick={() => {
                  const next = selectedType === g.type ? "" : g.type;
                  syncUrl(q, next, selectedLevel, sortBy);
                }}
                className={`rounded-full border px-3 py-1 transition-colors ${
                  selectedType === g.type
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border text-muted-foreground hover:text-foreground"
                }`}
              >
                {g.label} ({g.items.length})
              </button>
            ))}
          </nav>
        )}
      </div>

      {visibleGroups.length === 0 && (
        <p className="text-sm text-muted-foreground">
          No tracked titles match those filters. Try widening the level or search query, or sign in to add it from AniList, Syosetu, Kakuyomu, VNDB, MangaDex, or DLsite.
        </p>
      )}

      {visibleGroups.map((g) => (
        <section key={g.type} id={g.type} className="scroll-mt-20">
          <h2 className="text-h2 font-semibold">{g.label}</h2>
          <ul className="mt-4 grid grid-cols-3 gap-x-4 gap-y-6 sm:grid-cols-4 md:grid-cols-6">
            {g.items.map((t) => (
              <li key={t.id}>
                <Link href={t.href} className="group grid gap-1.5">
                  <Poster src={t.coverUrl} title={t.title} type={g.type} sizes="160px" />
                  <span className="line-clamp-2 text-sm font-medium group-hover:text-primary">{t.title}</span>
                  {t.summaryLine && <span className="text-micro text-dim">{t.summaryLine}</span>}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
