"use client";

import Image from "next/image";
import Link from "next/link";
import type { CSSProperties } from "react";
import { useEffect, useState } from "react";
import { ArrowRight, Check, Play, Plus, Square } from "lucide-react";
import type { MediaType } from "@/db/schema";
import { formatClock, formatCompact, formatDuration } from "@/lib/format";
import { MEDIA_TYPE_META } from "@/lib/media";
import { cn } from "@/lib/utils";
import { needsNoReferrer, Poster, shouldBypassImageOptimizer, Thumb } from "@/components/media/poster";
import { TypeDot } from "@/components/tracker/type-menu";

export interface HeroSpotlightItem {
  id: string;
  href: string;
  title: string;
  titleNative: string | null;
  mediaType: MediaType;
  year: number | null;
  coverUrl: string | null;
  tint: string | null;
  difficulty: number | null;
  characterCount: number | null;
  uniqueKanji: number | null;
  speechSpeed: number | null;
  learners: number;
  seconds: number;
}

interface DemoSession {
  id: string;
  title: string;
  mediaType: MediaType;
  coverUrl: string | null;
  seconds: number;
}

export function HeroSpotlight({ items }: { items: HeroSpotlightItem[] }) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [runningSince, setRunningSince] = useState<number | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [sessions, setSessions] = useState<DemoSession[]>([]);

  useEffect(() => {
    if (runningSince === null) return;
    const id = setInterval(() => {
      setElapsed(Math.max(0, Math.floor((Date.now() - runningSince) / 1000)));
    }, 1000);
    return () => clearInterval(id);
  }, [runningSince]);

  const item = items[activeIndex] ?? items[0];
  if (!item) return null;

  const stats: [string, string][] = [];
  if (item.difficulty != null) stats.push(["Jiten difficulty", `${item.difficulty.toFixed(2)} / 5`]);
  if (item.characterCount != null) stats.push(["Characters", formatCompact(item.characterCount)]);
  if (item.uniqueKanji != null) stats.push(["Unique kanji", formatCompact(item.uniqueKanji)]);
  else if (item.speechSpeed != null && item.speechSpeed > 0) {
    stats.push(["Speech speed", `${Math.round(item.speechSpeed)} mora/min`]);
  }
  if (item.learners > 0) stats.push(["Tracked", `${item.learners} learners · ${formatDuration(item.seconds)}`]);

  function logQuick(seconds: number) {
    if (!item) return;
    setSessions((prev) => [
      {
        id: `${Date.now()}-${prev.length}`,
        title: item.title,
        mediaType: item.mediaType,
        coverUrl: item.coverUrl,
        seconds,
      },
      ...prev.slice(0, 2),
    ]);
  }

  function toggleTimer() {
    if (runningSince === null) {
      setRunningSince(Date.now());
      setElapsed(0);
    } else {
      const secs = Math.max(60, elapsed);
      setRunningSince(null);
      setElapsed(0);
      logQuick(secs);
    }
  }

  return (
    <div className="grid gap-3">
      <div
        className="relative isolate overflow-hidden rounded-2xl border border-border/70 bg-surface"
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
            className="-z-10 scale-125 object-cover opacity-55 blur-2xl saturate-150 dark:opacity-35 dark:saturate-200"
          />
        )}
        <div className="absolute inset-0 -z-10 bg-gradient-to-r from-background via-background/88 to-background/35" />

        <div className="grid items-center gap-6 p-5 sm:grid-cols-[176px_minmax(0,1fr)] sm:gap-8 sm:p-8">
          <Link href={item.href} className="group mx-auto block w-36 shrink-0 sm:mx-0 sm:w-44">
            <Poster src={item.coverUrl} title={item.title} type={item.mediaType} sizes="176px" priority className="cover-glow" />
          </Link>

          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs text-dim">
              <span className="inline-flex items-center gap-1.5 font-medium text-foreground/80">
                <TypeDot type={item.mediaType} />
                {MEDIA_TYPE_META[item.mediaType].label}
              </span>
              {item.year && <span>· {item.year}</span>}
              <span>· Jiten.moe linguistic profile</span>
            </div>

            <h2 className="mt-1.5 text-2xl font-semibold tracking-tight sm:text-3xl">
              <Link href={item.href} className="transition-colors hover:text-primary">
                {item.title}
              </Link>
            </h2>
            {item.titleNative && (
              <p className="mt-0.5 text-base text-muted-foreground sm:text-lg" lang="ja">
                {item.titleNative}
              </p>
            )}

            {stats.length > 0 && (
              <dl className="mt-5 flex flex-wrap gap-x-8 gap-y-3">
                {stats.map(([label, value]) => (
                  <div key={label}>
                    <dt className="text-xs text-dim">{label}</dt>
                    <dd className="mt-0.5 text-lg font-semibold tabular-nums">{value}</dd>
                  </div>
                ))}
              </dl>
            )}

            <div className="mt-6 flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={toggleTimer}
                className={cn(
                  "inline-flex h-9 items-center gap-2 rounded-md px-3.5 text-sm font-medium transition-colors",
                  runningSince !== null
                    ? "bg-foreground text-background hover:opacity-90"
                    : "bg-primary text-primary-foreground hover:bg-accent-hover",
                )}
              >
                {runningSince !== null ? (
                  <>
                    <Square className="size-3.5 fill-current" />
                    <span className="tabular-nums">{formatClock(elapsed)} · Stop &amp; log</span>
                  </>
                ) : (
                  <>
                    <Play className="size-3.5 fill-current" />
                    Start timer
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => logQuick(30 * 60)}
                className="inline-flex h-9 items-center gap-1 rounded-md border border-border bg-background/75 px-3 text-sm font-medium text-foreground backdrop-blur-xs transition-colors hover:bg-surface"
              >
                <Plus className="size-3.5 text-primary" /> 30m
              </button>
              <button
                type="button"
                onClick={() => logQuick(45 * 60)}
                className="inline-flex h-9 items-center gap-1 rounded-md border border-border bg-background/75 px-3 text-sm font-medium text-foreground backdrop-blur-xs transition-colors hover:bg-surface"
              >
                <Plus className="size-3.5 text-primary" /> 45m
              </button>

              <Link
                href={item.href}
                className="ml-auto inline-flex items-center gap-1 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
              >
                Open title page <ArrowRight className="size-3.5" />
              </Link>
            </div>

            {sessions.length > 0 && (
              <div className="mt-4 divide-y divide-border/70 rounded-lg border border-border/70 bg-background/80 backdrop-blur-xs">
                {sessions.map((s) => (
                  <div key={s.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                    <Thumb src={s.coverUrl} title={s.title} size="sm" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">{s.title}</p>
                      <p className="flex items-center gap-1.5 text-xs text-dim">
                        <TypeDot type={s.mediaType} />
                        {MEDIA_TYPE_META[s.mediaType].label}
                      </p>
                    </div>
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-primary tabular-nums">
                      <Check className="size-3.5" /> {formatDuration(s.seconds)}
                    </span>
                  </div>
                ))}
                <div className="flex items-center justify-between gap-2 px-3 py-1.5 text-xs text-muted-foreground">
                  <span>Sandbox preview</span>
                  <Link href="/signup" className="font-medium text-primary hover:underline">
                    Save permanently with a free account →
                  </Link>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {items.length > 1 && (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" role="tablist" aria-label="Featured Japanese media">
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
                  "flex items-center gap-2.5 rounded-xl border px-3 py-2 text-left transition-colors",
                  active
                    ? "border-primary/50 bg-surface shadow-xs"
                    : "border-border/70 bg-background hover:bg-surface/70",
                )}
              >
                <Thumb src={candidate.coverUrl} title={candidate.title} size="sm" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-semibold text-foreground">{candidate.title}</p>
                  <p className="flex items-center gap-1.5 text-[11px] text-dim">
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
