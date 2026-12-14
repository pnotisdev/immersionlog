"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { Search, Volume2, X } from "lucide-react";
import type { MediaType } from "@/db/schema";
import { LENGTH_BAND_LABELS, type LengthBand } from "@/lib/titles-filters";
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
    lengthBand: LengthBand | null;
    tags: string[];
    voiced: boolean;
  }[];
}

const LENGTH_FILTERS = [
  { id: "", label: "All lengths" },
  { id: "short", label: LENGTH_BAND_LABELS.short },
  { id: "medium", label: LENGTH_BAND_LABELS.medium },
  { id: "epic", label: LENGTH_BAND_LABELS.epic },
] as const;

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
  const selectedLength = sp.get("length") ?? "";
  const voicedOnly = sp.get("voiced") === "1";
  const selectedTag = sp.get("tag") ?? "";
  const sortBy = sp.get("sort") ?? "";
  const [draftQ, setDraftQ] = useState<string | null>(null);
  const q = draftQ ?? spQ;

  function syncUrl(next: {
    q?: string;
    type?: string;
    level?: string;
    length?: string;
    voiced?: boolean;
    tag?: string;
    sort?: string;
  }) {
    const params = new URLSearchParams();
    const qVal = (next.q ?? q).trim();
    const typeVal = next.type ?? selectedType;
    const levelVal = next.level ?? selectedLevel;
    const lengthVal = next.length ?? selectedLength;
    const voicedVal = next.voiced ?? voicedOnly;
    const tagVal = next.tag ?? selectedTag;
    const sortVal = next.sort ?? sortBy;
    if (qVal) params.set("q", qVal);
    if (typeVal) params.set("type", typeVal);
    if (levelVal) params.set("level", levelVal);
    if (lengthVal) params.set("length", lengthVal);
    if (voicedVal) params.set("voiced", "1");
    if (tagVal) params.set("tag", tagVal);
    if (sortVal) params.set("sort", sortVal);
    const qs = params.toString();
    router.replace(qs ? `/titles?${qs}` : "/titles", { scroll: false });
  }

  const hasVoicedVns = groups.some((g) => g.type === "visual_novel" && g.items.some((i) => i.voiced));

  // Top tags across currently selected type (or all groups), keeping order by frequency.
  const topTags: { tag: string; count: number }[] = [];
  const tagCounts = new Map<string, { label: string; count: number }>();
  for (const g of groups) {
    if (selectedType && g.type !== selectedType) continue;
    for (const item of g.items) {
      for (const t of item.tags) {
        const key = t.toLowerCase();
        const prev = tagCounts.get(key);
        if (prev) prev.count += 1;
        else tagCounts.set(key, { label: t, count: 1 });
      }
    }
  }
  for (const entry of [...tagCounts.values()].sort((a, b) => b.count - a.count).slice(0, 14)) {
    topTags.push({ tag: entry.label, count: entry.count });
  }

  const hasActiveFilters = Boolean(q.trim() || selectedType || selectedLevel || selectedLength || voicedOnly || selectedTag || sortBy);

  const needle = q.trim().toLowerCase();
  const visibleGroups = groups
    .filter((g) => !selectedType || g.type === selectedType)
    .map((g) => {
      const filtered = g.items.filter((item) => {
        const textOk =
          !needle ||
          item.title.toLowerCase().includes(needle) ||
          (item.titleNative?.toLowerCase().includes(needle) ?? false);
        const levelOk = matchesLevel(item.difficulty, selectedLevel);
        const lengthOk = !selectedLength || item.lengthBand === selectedLength;
        const voicedOk = !voicedOnly || (g.type === "visual_novel" && item.voiced);
        const tagOk = !selectedTag || item.tags.some((t) => t.toLowerCase() === selectedTag.toLowerCase());
        return textOk && levelOk && lengthOk && voicedOk && tagOk;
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
                syncUrl({ q: v });
              }}
              className="pr-8 pl-9"
            />
            {q && (
              <button
                type="button"
                aria-label="Clear filter"
                onClick={() => {
                  setDraftQ("");
                  syncUrl({ q: "" });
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
              onChange={(e) => syncUrl({ sort: e.target.value })}
              className="h-9 rounded-sm border bg-surface px-2.5 text-sm text-foreground outline-none focus-visible:border-ring"
            >
              {SORT_OPTIONS.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={() => {
                setDraftQ("");
                router.replace("/titles", { scroll: false });
              }}
              className="text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
            >
              Clear filters
            </button>
          )}
        </div>

        <nav aria-label="Filter by difficulty" className="flex flex-wrap gap-2 text-xs">
          {LEVEL_FILTERS.map((lv) => (
            <button
              key={lv.id || "all"}
              type="button"
              onClick={() => syncUrl({ level: selectedLevel === lv.id ? "" : lv.id })}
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

        <nav aria-label="Filter by length and audio" className="flex flex-wrap items-center gap-2 text-xs">
          {LENGTH_FILTERS.map((len) => (
            <button
              key={len.id || "all-len"}
              type="button"
              onClick={() => syncUrl({ length: selectedLength === len.id ? "" : len.id })}
              className={`rounded-full border px-3 py-1 transition-colors ${
                selectedLength === len.id
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border text-muted-foreground hover:text-foreground"
              }`}
            >
              {len.label}
            </button>
          ))}

          {hasVoicedVns && (!selectedType || selectedType === "visual_novel") && (
            <button
              type="button"
              onClick={() => syncUrl({ voiced: !voicedOnly })}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 transition-colors ${
                voicedOnly
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border text-muted-foreground hover:text-foreground"
              }`}
            >
              <Volume2 className="size-3.5" />
              Voiced VNs only
            </button>
          )}
        </nav>

        {groups.length > 1 && (
          <nav aria-label="Filter by medium" className="flex flex-wrap gap-2 text-xs">
            <button
              type="button"
              onClick={() => syncUrl({ type: "" })}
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
                onClick={() => syncUrl({ type: selectedType === g.type ? "" : g.type })}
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

        {topTags.length > 0 && (
          <nav aria-label="Filter by genre or tag" className="flex flex-wrap gap-1.5 text-[11px]">
            {topTags.map(({ tag, count }) => {
              const active = selectedTag.toLowerCase() === tag.toLowerCase();
              return (
                <button
                  key={tag}
                  type="button"
                  onClick={() => syncUrl({ tag: active ? "" : tag })}
                  className={`rounded-md border px-2.5 py-0.5 transition-colors ${
                    active
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border/70 bg-muted/30 text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {tag} <span className="opacity-65">({count})</span>
                </button>
              );
            })}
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
                  <div className="relative">
                    <Poster src={t.coverUrl} title={t.title} type={g.type} sizes="160px" />
                    {t.voiced && (
                      <span className="absolute top-1.5 left-1.5 inline-flex items-center gap-0.5 rounded bg-background/85 px-1.5 py-0.5 text-[10px] font-medium text-foreground shadow-sm backdrop-blur-xs">
                        <Volume2 className="size-2.5" /> Voiced
                      </span>
                    )}
                  </div>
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
