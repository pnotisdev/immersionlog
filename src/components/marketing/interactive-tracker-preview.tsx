"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { CalendarPlus, Check, Play, Plus, Search, Square, Timer } from "lucide-react";
import type { MediaType } from "@/db/schema";
import { formatClock, formatDuration } from "@/lib/format";
import { MEDIA_TYPE_META } from "@/lib/media";
import type { SearchResult } from "@/lib/sources/types";
import { cn } from "@/lib/utils";
import { TypeDot } from "@/components/tracker/type-menu";

type Mode = "manual" | "timer";

interface DemoEntry {
  id: string;
  title: string;
  mediaType: MediaType;
  coverUrl: string | null;
  seconds: number;
}

const PRESETS: { label: string; seconds: number }[] = [
  { label: "15m", seconds: 15 * 60 },
  { label: "30m", seconds: 30 * 60 },
  { label: "45m", seconds: 45 * 60 },
  { label: "1h", seconds: 60 * 60 },
];

const TYPES: MediaType[] = ["anime", "manga", "visual_novel", "light_novel"];

/**
 * Interactive landing-page sandbox of the tracker bar: visitors can switch between
 * Manual and live Timer mode, pick a title from the real AniList/VNDB pool (or type
 * their own), and log sample sessions right in the hero.
 */
export function InteractiveTrackerPreview({ pool }: { pool: SearchResult[] }) {
  const defaultItem = useMemo(() => pool.find((p) => p.mediaType === "anime") ?? pool[0] ?? null, [pool]);
  const [mode, setMode] = useState<Mode>("manual");
  const [filterType, setFilterType] = useState<MediaType>(defaultItem?.mediaType ?? "anime");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<SearchResult | null>(defaultItem);
  const [durationSeconds, setDurationSeconds] = useState(45 * 60);
  const [runningSince, setRunningSince] = useState<number | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [entries, setEntries] = useState<DemoEntry[]>([]);
  const [interacted, setInteracted] = useState(false);

  useEffect(() => {
    if (runningSince === null) return;
    const id = setInterval(() => {
      setElapsed(Math.max(0, Math.floor((Date.now() - runningSince) / 1000)));
    }, 1000);
    return () => clearInterval(id);
  }, [runningSince]);

  const suggestions = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = q
      ? pool.filter((p) => p.title.toLowerCase().includes(q) || (p.titleNative ?? "").toLowerCase().includes(q))
      : pool.filter((p) => p.mediaType === filterType);
    return list.slice(0, 3);
  }, [pool, query, filterType]);

  const currentTitle = selected?.title ?? (query.trim() || MEDIA_TYPE_META[filterType].label);
  const currentType = selected?.mediaType ?? filterType;

  function addEntry(seconds: number) {
    setEntries((prev) => [
      {
        id: `${Date.now()}-${prev.length}`,
        title: currentTitle,
        mediaType: currentType,
        coverUrl: selected?.coverUrl ?? null,
        seconds,
      },
      ...prev.slice(0, 3),
    ]);
    setInteracted(true);
  }

  function startDemoTimer() {
    setRunningSince(Date.now());
    setElapsed(0);
    setInteracted(true);
  }

  function stopDemoTimer() {
    const secs = Math.max(60, elapsed);
    setRunningSince(null);
    setElapsed(0);
    addEntry(secs);
  }

  return (
    <div className="grid gap-3">
      <div className="overflow-hidden rounded-xl border border-border bg-surface">
        <div className="flex items-center justify-between gap-2 border-b border-border bg-surface-2/40 px-4 py-2.5">
          <span className="text-xs font-medium text-muted-foreground">Try logging a session</span>
          <div className="flex rounded-md bg-muted p-0.5" role="radiogroup" aria-label="Demo mode">
            <button
              type="button"
              role="radio"
              aria-checked={mode === "manual"}
              onClick={() => {
                setRunningSince(null);
                setElapsed(0);
                setMode("manual");
              }}
              className={cn(
                "inline-flex items-center gap-1 rounded-[5px] px-2 py-1 text-xs font-medium transition-colors",
                mode === "manual" ? "bg-surface text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground",
              )}
            >
              <CalendarPlus className="size-3.5" /> Manual
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={mode === "timer"}
              onClick={() => setMode("timer")}
              className={cn(
                "inline-flex items-center gap-1 rounded-[5px] px-2 py-1 text-xs font-medium transition-colors",
                mode === "timer" ? "bg-surface text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground",
              )}
            >
              <Timer className="size-3.5" /> Timer
            </button>
          </div>
        </div>

        <div className="grid gap-3 p-4">
          <div className="flex items-center gap-2 rounded-lg border border-border bg-background/60 px-3 py-2 focus-within:border-ring">
            <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            <input
              type="text"
              aria-label="Try typing an anime, manga, or novel"
              value={selected && query === "" ? selected.title : query}
              onChange={(e) => {
                setSelected(null);
                setQuery(e.target.value);
              }}
              placeholder="What are you watching or reading?"
              className="w-full min-w-0 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
            />
            <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-border bg-surface px-2.5 py-0.5 text-xs font-medium text-muted-foreground">
              <TypeDot type={currentType} />
              {MEDIA_TYPE_META[currentType].label}
            </span>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            {mode === "manual" ? (
              <div className="flex items-center gap-0.5 rounded-md bg-muted p-0.5" role="group" aria-label="Duration">
                {PRESETS.map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() => setDurationSeconds(p.seconds)}
                    className={cn(
                      "h-7 rounded-[5px] px-2.5 text-xs font-medium tabular-nums transition-colors",
                      durationSeconds === p.seconds ? "bg-surface text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            ) : (
              <span className="font-mono text-lg font-medium tabular-nums text-foreground">
                {formatClock(elapsed)}
              </span>
            )}

            {mode === "manual" ? (
              <button
                type="button"
                onClick={() => addEntry(durationSeconds)}
                className="inline-flex h-8 items-center gap-1.5 rounded-md bg-primary px-3.5 text-sm font-medium text-primary-foreground transition-colors hover:bg-accent-hover"
              >
                <Plus className="size-4" /> Add session
              </button>
            ) : runningSince !== null ? (
              <button
                type="button"
                onClick={stopDemoTimer}
                aria-label="Stop demo timer"
                className="inline-flex h-8 items-center gap-1.5 rounded-md bg-primary px-3.5 text-sm font-medium text-primary-foreground transition-colors hover:bg-accent-hover"
              >
                <Square className="size-3 fill-current" /> Stop &amp; log
              </button>
            ) : (
              <button
                type="button"
                onClick={startDemoTimer}
                aria-label="Start demo timer"
                className="inline-flex h-8 items-center gap-1.5 rounded-md bg-primary px-3.5 text-sm font-medium text-primary-foreground transition-colors hover:bg-accent-hover"
              >
                <Play className="size-3.5 fill-current" /> Start timer
              </button>
            )}
          </div>
        </div>

        <div className="border-t border-border px-2 py-2">
          <p className="px-2 pb-1 text-xs font-medium text-dim">
            {query.trim() ? "Matching titles" : `Sample ${MEDIA_TYPE_META[filterType].label.toLowerCase()} titles`}
          </p>
          {suggestions.length > 0 ? (
            suggestions.map((r) => {
              const active = selected?.sourceId === r.sourceId && selected?.source === r.source;
              return (
                <button
                  key={`${r.source}:${r.sourceId}`}
                  type="button"
                  onClick={() => {
                    setSelected(r);
                    setFilterType(r.mediaType);
                    setQuery("");
                  }}
                  className={cn(
                    "flex w-full items-center gap-3 rounded-md px-2 py-1.5 text-left text-sm transition-colors",
                    active ? "bg-muted" : "hover:bg-muted/60",
                  )}
                >
                  <span className="h-9 w-6 shrink-0 overflow-hidden rounded-[3px] bg-muted">
                    {r.coverUrl && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={r.coverUrl} alt="" className="h-full w-full object-cover" loading="lazy" referrerPolicy="no-referrer" />
                    )}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{r.title}</span>
                    <span className="block truncate text-xs text-muted-foreground">{[r.titleNative, r.year].filter(Boolean).join(" · ")}</span>
                  </span>
                  <span className={cn("inline-flex shrink-0 items-center gap-1 text-xs", active ? "font-medium text-primary" : "text-dim")}>
                    {active && <Check className="size-3" />}
                    {active ? "Picked" : "Pick"}
                  </span>
                </button>
              );
            })
          ) : (
            <p className="px-2 py-2 text-xs text-muted-foreground">Press Add session to log &ldquo;{query.trim()}&rdquo; as a sample entry.</p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 border-t border-border bg-surface-2/30 px-4 py-2.5 text-xs">
          <span className="mr-1 text-dim">Switch medium</span>
          {TYPES.map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => {
                setFilterType(t);
                setQuery("");
                const first = pool.find((p) => p.mediaType === t);
                if (first) setSelected(first);
              }}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 transition-colors",
                filterType === t ? "border-foreground/30 bg-surface font-medium text-foreground" : "border-border text-muted-foreground hover:text-foreground",
              )}
            >
              <TypeDot type={t} />
              {MEDIA_TYPE_META[t].label}
            </button>
          ))}
        </div>
      </div>

      {entries.length > 0 && (
        <div className="overflow-hidden rounded-xl border border-border bg-surface">
          <ul className="divide-y divide-border">
            {entries.map((e) => (
              <li key={e.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                <TypeDot type={e.mediaType} />
                <span className="min-w-0 flex-1 truncate font-medium">{e.title}</span>
                <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{formatDuration(e.seconds)}</span>
              </li>
            ))}
          </ul>
          {interacted && (
            <p className="border-t border-border bg-surface-2/40 px-4 py-2 text-xs text-muted-foreground">
              Saved only in this preview.{" "}
              <Link href="/signup" className="font-medium text-primary underline-offset-4 hover:underline">
                Create a free account
              </Link>{" "}
              to keep your log.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
