"use client";

import Image from "next/image";
import Link from "next/link";
import type { CSSProperties } from "react";
import { useEffect, useMemo, useState } from "react";
import { ArrowRight, CalendarPlus, Check, Play, Plus, Square, Timer } from "lucide-react";
import type { MediaType } from "@/db/schema";
import { formatClock, formatCompact, formatDuration } from "@/lib/format";
import { MEDIA_TYPE_META } from "@/lib/media";
import { cn } from "@/lib/utils";
import { Mascot } from "@/components/layout/mascot";
import type { HeroSpotlightItem } from "@/components/marketing/hero-spotlight";
import { needsNoReferrer, Poster, shouldBypassImageOptimizer, Thumb } from "@/components/media/poster";
import { TypeDot } from "@/components/tracker/type-menu";

type Mode = "manual" | "timer";

interface DiaryEntry {
  id: string;
  title: string;
  mediaType: MediaType;
  coverUrl: string | null;
  seconds: number;
  note: string | null;
  loggedByVisitor?: boolean;
}

const PRESETS: { label: string; seconds: number }[] = [
  { label: "15m", seconds: 15 * 60 },
  { label: "30m", seconds: 30 * 60 },
  { label: "45m", seconds: 45 * 60 },
  { label: "1h", seconds: 60 * 60 },
];

const DEFAULT_NOTE_BY_TYPE: Partial<Record<MediaType, string>> = {
  anime: "Ep. 4 without English subs",
  visual_novel: "Ch. 2 with Yomitan texthooker",
  light_novel: "28 pages on the train",
  manga: "2 chapters, looked up 6 words",
};

/**
 * Interactive study-journal demo for the homepage hero: visitors pick between real
 * Japanese titles, switch between Manual presets and a live timer, add a short note,
 * and watch the diary strip below update immediately.
 */
export function InteractiveHeroDemo({ items }: { items: HeroSpotlightItem[] }) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [mode, setMode] = useState<Mode>("manual");
  const [durationSeconds, setDurationSeconds] = useState(45 * 60);
  const [note, setNote] = useState("");
  const [runningSince, setRunningSince] = useState<number | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [visitorEntries, setVisitorEntries] = useState<DiaryEntry[]>([]);

  useEffect(() => {
    if (runningSince === null) return;
    const id = setInterval(() => {
      setElapsed(Math.max(0, Math.floor((Date.now() - runningSince) / 1000)));
    }, 1000);
    return () => clearInterval(id);
  }, [runningSince]);

  const seedEntries = useMemo<DiaryEntry[]>(() => {
    const first = items[0];
    const second = items[1] ?? items[0];
    const seeded: DiaryEntry[] = [];
    if (first) {
      seeded.push({
        id: `seed-0-${first.id}`,
        title: first.title,
        mediaType: first.mediaType,
        coverUrl: first.coverUrl,
        seconds: 45 * 60,
        note: DEFAULT_NOTE_BY_TYPE[first.mediaType] ?? "Finished a chapter cleanly",
      });
    }
    if (second && second.id !== first?.id) {
      seeded.push({
        id: `seed-1-${second.id}`,
        title: second.title,
        mediaType: second.mediaType,
        coverUrl: second.coverUrl,
        seconds: 32 * 60,
        note: DEFAULT_NOTE_BY_TYPE[second.mediaType] ?? "Tracked with Yomitan lookups",
      });
    }
    return seeded;
  }, [items]);

  const item = items[activeIndex] ?? items[0];
  if (!item) return null;

  const displayedEntries = [...visitorEntries, ...seedEntries].slice(0, 4);
  const todaySeconds = displayedEntries.reduce((acc, entry) => acc + entry.seconds, 0);

  const metrics: [string, string][] = [];
  if (item.difficulty != null) metrics.push(["Difficulty", `${item.difficulty.toFixed(1)} / 5`]);
  if (item.characterCount != null) metrics.push(["Length", `${formatCompact(item.characterCount)} chars`]);
  if (item.speechSpeed != null && item.speechSpeed > 0) {
    metrics.push(["Speech", `${Math.round(item.speechSpeed)} mora/min`]);
  } else if (item.uniqueKanji != null) {
    metrics.push(["Unique kanji", formatCompact(item.uniqueKanji)]);
  }

  function appendSession(seconds: number) {
    if (!item) return;
    const cleanNote = note.trim() || DEFAULT_NOTE_BY_TYPE[item.mediaType] || null;
    setVisitorEntries((prev) => [
      {
        id: `demo-${Date.now()}-${prev.length}`,
        title: item.title,
        mediaType: item.mediaType,
        coverUrl: item.coverUrl,
        seconds,
        note: cleanNote,
        loggedByVisitor: true,
      },
      ...prev,
    ]);
    setNote("");
  }

  function toggleTimer() {
    if (runningSince === null) {
      setRunningSince(Date.now());
      setElapsed(0);
    } else {
      const secs = Math.max(60, elapsed);
      setRunningSince(null);
      setElapsed(0);
      appendSession(secs);
    }
  }

  return (
    <div className="relative grid gap-3">
      {/* Perched pixel cat sitting right on top of the study-journal demo frame */}
      <div className="pointer-events-none hidden justify-end pr-6 sm:flex">
        <div className="-mb-px flex items-end gap-3">
          <span className="mb-2.5 inline-flex items-center gap-1.5 text-xs text-muted-foreground">
            <span
              className={cn(
                "size-1.5 rounded-full",
                runningSince !== null ? "animate-pulse bg-primary" : "bg-primary/80",
              )}
            />
            {runningSince !== null ? `Timing ${item.title}…` : "Try logging a session below"}
          </span>
          <Mascot size={80} perched />
        </div>
      </div>

      <div
        className="relative isolate overflow-hidden rounded-lg border border-line-strong/80 bg-surface"
        style={item.tint ? ({ "--tint": item.tint } as CSSProperties) : undefined}
      >
        {item.coverUrl && (
          <Image
            src={item.coverUrl}
            alt=""
            fill
            sizes="480px"
            priority
            unoptimized={shouldBypassImageOptimizer(item.coverUrl)}
            referrerPolicy={needsNoReferrer(item.coverUrl) ? "no-referrer" : undefined}
            className="-z-10 scale-125 object-cover opacity-45 blur-2xl saturate-150 dark:opacity-28 dark:saturate-180"
          />
        )}
        <div className="absolute inset-0 -z-10 bg-gradient-to-br from-background/95 via-background/88 to-background/60" />

        <div className="grid gap-6 p-5 sm:p-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] lg:gap-8">
          {/* Left: Selected Japanese title & Jiten metrics */}
          <div className="flex flex-col gap-5 sm:flex-row sm:items-start">
            <Link href={item.href} className="group mx-auto block w-32 shrink-0 sm:mx-0 sm:w-36">
              <Poster
                src={item.coverUrl}
                title={item.title}
                type={item.mediaType}
                sizes="144px"
                priority
                className="cover-glow"
              />
            </Link>

            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                <TypeDot type={item.mediaType} />
                <span className="font-medium text-foreground">{MEDIA_TYPE_META[item.mediaType].label}</span>
                {item.year && <span>· {item.year}</span>}
              </div>

              <h2 className="font-editorial mt-1.5 text-2xl leading-[1.15] font-medium tracking-tight text-foreground">
                <Link href={item.href} className="transition-colors hover:text-primary">
                  {item.title}
                </Link>
              </h2>
              {item.titleNative && (
                <p className="mt-1 truncate text-sm text-muted-foreground" lang="ja">
                  {item.titleNative}
                </p>
              )}

              {metrics.length > 0 && (
                <dl className="mt-4 grid grid-cols-3 gap-3 border-y border-border/80 py-2.5">
                  {metrics.map(([label, value]) => (
                    <div key={label} className="min-w-0">
                      <dt className="text-[11px] text-dim">{label}</dt>
                      <dd className="mt-0.5 truncate text-sm font-semibold tabular-nums text-foreground">{value}</dd>
                    </div>
                  ))}
                </dl>
              )}

              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-muted-foreground tabular-nums">
                  {item.learners > 0
                    ? `${item.learners} ${item.learners === 1 ? "learner" : "learners"} · ${formatDuration(item.seconds)}`
                    : "Jiten linguistic data"}
                </span>
                <Link
                  href={item.href}
                  className="inline-flex items-center gap-1 font-medium text-primary hover:underline hover:underline-offset-4"
                >
                  Title details <ArrowRight className="size-3" />
                </Link>
              </div>
            </div>
          </div>

          {/* Right: Interactive journal entry composer + live diary preview */}
          <div className="flex flex-col justify-between gap-4 border-t border-border/80 pt-5 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-7">
            <div className="grid gap-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-foreground">Interactive demo</span>
                <div className="flex rounded-md bg-muted p-0.5" role="radiogroup" aria-label="Demo tracking mode">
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
                      "inline-flex items-center gap-1 rounded-[4px] px-2 py-1 text-xs font-medium transition-colors",
                      mode === "manual"
                        ? "bg-surface text-foreground shadow-xs"
                        : "text-muted-foreground hover:text-foreground",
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
                      "inline-flex items-center gap-1 rounded-[4px] px-2 py-1 text-xs font-medium transition-colors",
                      mode === "timer"
                        ? "bg-surface text-foreground shadow-xs"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    <Timer className="size-3.5" /> Timer
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {mode === "manual" ? (
                  <div className="flex items-center gap-0.5 rounded-md bg-muted p-0.5" role="group" aria-label="Duration preset">
                    {PRESETS.map((p) => (
                      <button
                        key={p.label}
                        type="button"
                        onClick={() => setDurationSeconds(p.seconds)}
                        className={cn(
                          "h-7 rounded-[4px] px-2.5 text-xs font-medium tabular-nums transition-colors",
                          durationSeconds === p.seconds
                            ? "bg-surface text-foreground shadow-xs"
                            : "text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                ) : (
                  <span className="font-mono text-xl font-medium tabular-nums text-foreground">
                    {formatClock(elapsed)}
                  </span>
                )}

                <div className="ml-auto">
                  {mode === "manual" ? (
                    <button
                      type="button"
                      onClick={() => appendSession(durationSeconds)}
                      className="inline-flex h-8 items-center gap-1.5 rounded-md bg-primary px-3.5 text-xs font-medium text-primary-foreground transition-colors hover:bg-accent-hover"
                    >
                      <Plus className="size-3.5" /> Log session
                    </button>
                  ) : runningSince !== null ? (
                    <button
                      type="button"
                      onClick={toggleTimer}
                      className="inline-flex h-8 items-center gap-1.5 rounded-md bg-foreground px-3.5 text-xs font-medium text-background transition-opacity hover:opacity-90"
                    >
                      <Square className="size-3 fill-current" /> Stop &amp; log
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={toggleTimer}
                      className="inline-flex h-8 items-center gap-1.5 rounded-md bg-primary px-3.5 text-xs font-medium text-primary-foreground transition-colors hover:bg-accent-hover"
                    >
                      <Play className="size-3 fill-current" /> Start timer
                    </button>
                  )}
                </div>
              </div>

              <input
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && mode === "manual") {
                    e.preventDefault();
                    appendSession(durationSeconds);
                  }
                }}
                aria-label="Optional session note"
                placeholder={DEFAULT_NOTE_BY_TYPE[item.mediaType] ?? "Add a short journal note…"}
                className="h-8 w-full rounded-md border border-border bg-background/75 px-3 text-xs text-foreground outline-none placeholder:text-dim focus:border-primary"
              />
            </div>

            {/* Letterboxd-style diary strip */}
            <div className="border-t border-border/80 pt-3">
              <div className="flex items-baseline justify-between text-xs">
                <span className="font-medium text-foreground">Today&apos;s log</span>
                <span className="font-mono font-medium text-foreground tabular-nums">
                  {formatDuration(todaySeconds)}
                </span>
              </div>
              <ul className="mt-2 divide-y divide-border/60">
                {displayedEntries.map((entry) => (
                  <li key={entry.id} className="flex items-center gap-2.5 py-2 text-xs">
                    <Thumb src={entry.coverUrl} title={entry.title} size="sm" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium text-foreground">{entry.title}</p>
                      <p className="flex items-center gap-1.5 truncate text-muted-foreground">
                        <TypeDot type={entry.mediaType} />
                        <span className="truncate">{entry.note ?? MEDIA_TYPE_META[entry.mediaType].label}</span>
                      </p>
                    </div>
                    <span
                      className={cn(
                        "inline-flex shrink-0 items-center gap-1 font-mono font-medium tabular-nums",
                        entry.loggedByVisitor ? "text-primary" : "text-foreground",
                      )}
                    >
                      {entry.loggedByVisitor && <Check className="size-3" />}
                      {formatDuration(entry.seconds)}
                    </span>
                  </li>
                ))}
              </ul>
              {visitorEntries.length > 0 && (
                <div className="mt-1.5 flex items-center justify-between border-t border-border/60 pt-2 text-xs">
                  <span className="text-muted-foreground">Sandbox preview only</span>
                  <Link href="/signup" className="font-medium text-primary hover:underline">
                    Save your log with a free account →
                  </Link>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Title switcher strip */}
      {items.length > 1 && (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" role="tablist" aria-label="Try another medium">
          {items.map((candidate, idx) => {
            const active = idx === activeIndex;
            return (
              <button
                key={candidate.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  setRunningSince(null);
                  setElapsed(0);
                  setActiveIndex(idx);
                }}
                className={cn(
                  "flex items-center gap-2.5 rounded-md border px-3 py-2 text-left transition-colors",
                  active
                    ? "border-primary/60 bg-surface"
                    : "border-border/80 bg-background/60 hover:bg-surface/80",
                )}
              >
                <Thumb src={candidate.coverUrl} title={candidate.title} size="sm" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-semibold text-foreground">{candidate.title}</p>
                  <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                    <TypeDot type={candidate.mediaType} />
                    <span>{MEDIA_TYPE_META[candidate.mediaType].label}</span>
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
