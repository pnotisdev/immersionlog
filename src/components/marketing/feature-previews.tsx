import { CalendarPlus, ChevronDown, Plus, Search, Timer } from "lucide-react";
import type { MediaType } from "@/db/schema";
import { typeColor } from "@/lib/categories";
import { formatDuration } from "@/lib/format";
import { MEDIA_TYPE_META } from "@/lib/media";
import type { LandingDemo } from "@/lib/marketing-preview";
import type { SearchResult } from "@/lib/sources/types";
import { TypeDot } from "@/components/tracker/type-menu";

/**
 * Static pictures of the tracker's pieces for the landing page's feature sections. They
 * mirror the real components (src/components/tracker/*) closely but carry no state and
 * no actions: a visitor isn't signed in, and a button that does nothing is worse than a
 * picture of one.
 */

/** The entry bar in manual mode, mid-search, with its suggestion list open. */
export function TrackerPreview({ pool }: { pool: SearchResult[] }) {
  const anime = pool.filter((p) => p.mediaType === "anime").slice(0, 3);
  return (
    <div aria-hidden className="grid select-none">
      <div className="flex flex-col gap-2 rounded-xl border border-border bg-surface p-2 shadow-lg shadow-black/5 sm:flex-row sm:items-center sm:gap-1 sm:py-1.5 sm:pr-2 sm:pl-4 dark:shadow-none">
        <div className="flex h-11 min-w-0 flex-1 items-center gap-2 px-2 sm:px-0">
          <Search className="size-4 shrink-0 text-muted-foreground" />
          <span className="truncate text-[15px]">
            {anime[0]?.title.split(/[:\s]/)[0] ?? "frieren"}
            <span className="ml-px inline-block h-4 w-px animate-pulse bg-foreground align-middle" />
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-1 border-t border-border pt-2 text-sm sm:border-t-0 sm:pt-0">
          <span className="inline-flex h-9 items-center gap-2 rounded-md px-2.5">
            <TypeDot type="anime" /> Anime <ChevronDown className="size-3.5 text-muted-foreground" />
          </span>
          <span className="hidden h-9 items-center rounded-md px-2 tabular-nums text-muted-foreground lg:inline-flex">Today</span>
          <span className="inline-flex h-9 items-center rounded-md px-2 font-medium tabular-nums">45m</span>
          <span className="ml-auto inline-flex h-10 items-center gap-1.5 rounded-full bg-primary px-4 font-medium text-primary-foreground sm:ml-1">
            <Plus className="size-4" /> Add
          </span>
        </div>
      </div>

      <div className="relative z-10 mt-2 w-[min(100%,24rem)] rounded-lg bg-popover p-1.5 text-popover-foreground shadow-xl ring-1 ring-foreground/10 sm:ml-6">
        <p className="px-2 pt-1.5 pb-1 text-xs font-medium text-muted-foreground">New anime from AniList</p>
        {anime.map((r, i) => (
          <div key={r.sourceId} className={`flex items-center gap-2.5 rounded-md px-2 py-1.5 text-sm ${i === 0 ? "bg-muted" : ""}`}>
            <span className="h-9 w-6 shrink-0 overflow-hidden rounded-[3px] bg-muted">
              {r.coverUrl && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={r.coverUrl} alt="" className="h-full w-full object-cover" loading="lazy" />
              )}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">{r.title}</span>
              <span className="block truncate text-xs text-muted-foreground">{[r.titleNative, r.year].filter(Boolean).join(" · ")}</span>
            </span>
            <span className="text-xs text-primary">Add</span>
          </div>
        ))}
        <div className="mt-1 flex flex-wrap items-center gap-1 border-t border-border px-2 pt-2 pb-1 text-xs">
          <span className="mr-1 text-muted-foreground">Search as</span>
          {(["anime", "manga", "visual_novel", "book"] as MediaType[]).map((t) => (
            <span key={t} className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 ${t === "anime" ? "border-foreground/30 bg-muted font-medium" : "border-border text-muted-foreground"}`}>
              <TypeDot type={t} />
              {MEDIA_TYPE_META[t].label}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

/** The two modes, side by side: ▶ for now, Manual for earlier. */
export function ModeChips() {
  return (
    <div aria-hidden className="inline-flex rounded-md bg-muted p-0.5 text-xs font-medium">
      <span className="inline-flex h-7 items-center gap-1.5 rounded-[5px] bg-surface px-2.5 shadow-xs">
        <Timer className="size-3.5" /> Timer
      </span>
      <span className="inline-flex h-7 items-center gap-1.5 px-2.5 text-muted-foreground">
        <CalendarPlus className="size-3.5" /> Manual
      </span>
    </div>
  );
}

const WD = new Intl.DateTimeFormat("en", { timeZone: "UTC", weekday: "short" });
const FIRST_HOUR = 6;
const HOURS = 18; // 06:00 – 24:00
const HOUR_PX = 22;

/** The week calendar: every entry a block at its real time and length, coloured by medium. */
export function CalendarPreview({ demo }: { demo: LandingDemo }) {
  const totals = demo.calendarDays.map((_, i) =>
    demo.calendar.filter((b) => b.day === i).reduce((a, b) => a + (b.end - b.start) * 60, 0),
  );
  return (
    <div aria-hidden className="overflow-hidden rounded-xl border border-border bg-surface shadow-lg shadow-black/5 select-none dark:shadow-none">
      <div className="grid grid-cols-[2.5rem_repeat(7,minmax(0,1fr))] border-b border-border">
        <div />
        {demo.calendarDays.map((k, i) => (
          <div key={k} className="border-l border-border px-1.5 py-1.5 sm:px-2">
            <p className="text-[10px] text-muted-foreground sm:text-[11px]">
              {WD.format(new Date(`${k}T00:00:00Z`))} {Number(k.slice(8))}
            </p>
            <p className="text-[11px] font-semibold tabular-nums sm:text-xs">{formatDuration(totals[i])}</p>
          </div>
        ))}
      </div>
      <div className="relative grid grid-cols-[2.5rem_repeat(7,minmax(0,1fr))]" style={{ height: HOURS * HOUR_PX }}>
        <div className="relative">
          {Array.from({ length: HOURS / 3 }, (_, i) => (
            <span key={i} className="absolute right-1.5 -translate-y-1/2 text-[9px] text-muted-foreground tabular-nums" style={{ top: i * 3 * HOUR_PX }}>
              {i === 0 ? "" : `${String(FIRST_HOUR + i * 3).padStart(2, "0")}:00`}
            </span>
          ))}
        </div>
        {demo.calendarDays.map((k, di) => (
          <div key={k} className="relative border-l border-border">
            {Array.from({ length: HOURS / 3 }, (_, i) => (
              <div key={i} className="absolute inset-x-0 border-t border-border/60" style={{ top: i * 3 * HOUR_PX }} />
            ))}
            {demo.calendar
              .filter((b) => b.day === di && b.end > FIRST_HOUR * 60)
              .map((b, i) => {
                const start = Math.max(b.start, FIRST_HOUR * 60);
                const color = typeColor(b.mediaType);
                return (
                  <div
                    key={i}
                    className="absolute inset-x-0.5 overflow-hidden rounded-[4px] border-l-[3px] px-1 text-[9px] leading-tight font-medium sm:text-[10px]"
                    style={{
                      top: ((start - FIRST_HOUR * 60) / 60) * HOUR_PX + 1,
                      height: Math.max(10, ((b.end - start) / 60) * HOUR_PX - 2),
                      borderLeftColor: color,
                      background: `color-mix(in oklab, ${color} 18%, var(--surface))`,
                    }}
                  >
                    <span className="block truncate">{b.title}</span>
                  </div>
                );
              })}
          </div>
        ))}
      </div>
    </div>
  );
}
