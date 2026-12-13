"use client";

import Image from "next/image";
import type { CSSProperties } from "react";
import { Check, Plus } from "lucide-react";
import { formatCompact } from "@/lib/format";
import { MEDIA_TYPE_META } from "@/lib/media";
import type { SearchResult } from "@/lib/sources";
import { isVndbImage, Poster, shouldBypassImageOptimizer } from "@/components/media/poster";
import { Button } from "@/components/ui/button";
import { useAddToLibrary } from "./discover-tile";

/**
 * A shelf's first pick at full size, opened the way a title page is: its cover blurred into
 * a wash behind it, the poster in front with a shadow in the cover's colour (--tint, see
 * src/lib/cover-tint.ts), and the numbers a learner decides on. The poster and the button
 * both add it to the library and open it, like any Discover tile.
 */
export function Spotlight({
  item,
  difficulty,
  characterCount,
  speechSpeed,
  tint,
}: {
  item: SearchResult;
  difficulty: number | null;
  characterCount: number | null;
  speechSpeed: number | null;
  tint: string | null;
}) {
  const { add, added, pending } = useAddToLibrary(item);
  const stats: [string, string][] = [];
  if (difficulty != null) stats.push(["Difficulty", `${difficulty.toFixed(1)} / 5`]);
  if (characterCount != null) stats.push(["Characters", formatCompact(characterCount)]);
  if (speechSpeed != null && speechSpeed > 0) stats.push(["Speech speed", `${Math.round(speechSpeed)} mora/min`]);

  return (
    <div className="relative isolate overflow-hidden rounded-2xl border border-border/60" style={tint ? ({ "--tint": tint } as CSSProperties) : undefined}>
      {item.coverUrl && (
        <Image
          src={item.coverUrl}
          alt=""
          fill
          sizes="240px"
          unoptimized={shouldBypassImageOptimizer(item.coverUrl)}
          referrerPolicy={isVndbImage(item.coverUrl) ? "no-referrer" : undefined}
          className="-z-10 scale-125 object-cover opacity-70 blur-2xl saturate-150 dark:opacity-50 dark:saturate-200"
        />
      )}
      {/* The text sits on the left, so the page colour is held behind it whatever the cover is. */}
      <div className="absolute inset-0 -z-10 bg-gradient-to-r from-background via-background/80 to-background/20" />

      <div className="flex items-center gap-5 p-4 sm:gap-8 sm:p-7">
        <button
          type="button"
          onClick={() => add(true)}
          disabled={pending}
          aria-label={`Add ${item.title} to your library`}
          className="w-28 shrink-0 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring/50 sm:w-44"
        >
          <Poster src={item.coverUrl} title={item.title} type={item.mediaType} sizes="176px" className="cover-glow" />
        </button>
        <div className="min-w-0">
          <p className="text-meta text-dim">
            {MEDIA_TYPE_META[item.mediaType].label}
            {item.year ? ` · ${item.year}` : ""}
          </p>
          <h3 className="mt-1 text-h1 font-semibold sm:text-display">{item.title}</h3>
          {item.titleNative && (
            <p className="mt-0.5 text-muted-foreground sm:text-lg" lang="ja">
              {item.titleNative}
            </p>
          )}
          {stats.length > 0 && (
            <dl className="mt-4 flex flex-wrap gap-x-8 gap-y-2">
              {stats.map(([label, value]) => (
                <div key={label}>
                  <dt className="text-meta text-dim">{label}</dt>
                  <dd className="text-h2 font-semibold tabular-nums">{value}</dd>
                </div>
              ))}
            </dl>
          )}
          {item.description && <p className="mt-4 hidden max-w-prose text-sm leading-relaxed text-muted-foreground sm:line-clamp-3">{item.description}</p>}
          <Button className="mt-5" onClick={() => add(true)} disabled={pending}>
            {added ? <Check /> : <Plus />} Add to library
          </Button>
        </div>
      </div>
    </div>
  );
}
