"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { CalendarRange, ChevronDown, ChevronLeft, ChevronRight, Filter } from "lucide-react";
import { useT } from "@/lib/i18n/client";
import { CATEGORY_META, CATEGORY_ORDER, type Category } from "@/lib/categories";
import type { RangePreset } from "@/lib/dates";
import { cn } from "@/lib/utils";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

// Rolling windows ending today. The calendar ones (this week, month, year) still work from links.
const PRESETS: { key: RangePreset; label: string; title: string }[] = [
  { key: "today", label: "range::1d", title: "Today" },
  { key: "7d", label: "range::7d", title: "Last 7 days" },
  { key: "1m", label: "range::1m", title: "Past month" },
  { key: "3m", label: "range::3m", title: "Past 3 months" },
  { key: "6m", label: "range::6m", title: "Past 6 months" },
  { key: "365d", label: "range::1y", title: "Last 365 days" },
  { key: "all", label: "All time", title: "All time" },
];

/**
 * Reports' one filter row: Summary/Detailed, the period (day … all time), ‹ › to step
 * through periods, and a custom range. Everything is in the URL, so the pages stay
 * server-rendered and every view is linkable.
 */
export function RangeBar({
  preset,
  offset,
  steppable,
  label,
  from,
  to,
  view,
  category,
}: {
  preset: RangePreset | "custom";
  offset: number;
  steppable: boolean;
  label: string;
  from?: string;
  to?: string;
  view: "summary" | "detailed";
  /** Active category filter (?cat=), applied to everything the range drives. */
  category: Category | null;
}) {
  const t = useT();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [custom, setCustom] = useState(preset === "custom");

  function href(next: Record<string, string | null>, path = pathname) {
    const p = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(next)) {
      if (v === null) p.delete(k);
      else p.set(k, v);
    }
    const qs = p.toString();
    return qs ? `${path}?${qs}` : path;
  }

  const stepBtn = "flex size-8 items-center justify-center rounded-md border border-border bg-surface transition-colors hover:bg-muted";

  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <div role="tablist" aria-label={t("Report")} className="flex rounded-md bg-muted p-0.5">
          {(
            [
              ["summary", t("Summary"), "/stats"],
              ["detailed", t("Detailed"), "/log"],
            ] as const
          ).map(([v, l, path]) => (
            <Link
              key={v}
              role="tab"
              aria-selected={view === v}
              href={href({}, path)}
              className={cn(
                "inline-flex h-7 items-center rounded-[5px] px-3 text-xs font-medium transition-colors",
                view === v ? "bg-surface text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {l}
            </Link>
          ))}
        </div>

        <div className="flex items-center gap-1">
          {steppable && (
            <>
              <Link href={href({ offset: String(offset - 1) })} aria-label={t("Previous period")} className={stepBtn}>
                <ChevronLeft className="size-4" />
              </Link>
              <Link
                href={href({ offset: offset + 1 >= 0 ? null : String(offset + 1) })}
                aria-label={t("Next period")}
                aria-disabled={offset >= 0}
                className={cn(stepBtn, offset >= 0 && "pointer-events-none opacity-40")}
              >
                <ChevronRight className="size-4" />
              </Link>
            </>
          )}
          <h1 className="ml-2 text-lg font-semibold tracking-tight">{t(label)}</h1>
          {offset < 0 && (
            <Link href={href({ offset: null })} className="ml-2 text-xs text-muted-foreground hover:text-foreground">
              {t("Back to current")}
            </Link>
          )}
        </div>

        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <button
                type="button"
                className={cn(
                  "inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium transition-colors hover:bg-muted aria-expanded:bg-muted",
                  category ? "border-foreground/25 bg-surface" : "border-border bg-surface text-muted-foreground",
                )}
              />
            }
          >
            {category ? (
              <span className="size-2 rounded-full" style={{ background: CATEGORY_META[category].color }} aria-hidden />
            ) : (
              <Filter className="size-3.5" />
            )}
            {category ? CATEGORY_META[category].label : t("All categories")}
            <ChevronDown className="size-3.5 opacity-60" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-52">
            <DropdownMenuRadioGroup value={category ?? "all"} onValueChange={(v) => router.push(href({ cat: v === "all" ? null : String(v) }))}>
              <DropdownMenuRadioItem value="all">{t("All categories")}</DropdownMenuRadioItem>
              <DropdownMenuSeparator />
              {CATEGORY_ORDER.map((c) => (
                <DropdownMenuRadioItem key={c} value={c}>
                  <span className="size-2 rounded-full" style={{ background: CATEGORY_META[c].color }} aria-hidden />
                  {t(CATEGORY_META[c].label)}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>

        <div className="no-scrollbar -mx-4 flex w-[calc(100%+2rem)] gap-1 overflow-x-auto px-4 sm:mx-0 sm:ml-auto sm:w-auto sm:px-0">
          {PRESETS.map((p) => (
            <Link
              key={p.key}
              href={href({ range: p.key, offset: null, from: null, to: null })}
              aria-current={preset === p.key ? "page" : undefined}
              title={t(p.title)}
              className={cn(
                "shrink-0 rounded-md px-2.5 py-1.5 text-xs font-medium tabular-nums transition-colors",
                preset === p.key ? "bg-accent font-medium text-accent-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              {t(p.label)}
            </Link>
          ))}
          <button
            type="button"
            onClick={() => setCustom((v) => !v)}
            aria-expanded={custom}
            className={cn(
              "inline-flex shrink-0 items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors",
              preset === "custom" ? "bg-accent font-medium text-accent-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
          >
            <CalendarRange className="size-3.5" /> {t("Custom")}
          </button>
        </div>
      </div>

      {custom && (
        <form method="get" action={pathname} className="flex flex-wrap items-center gap-2 text-sm sm:justify-end">
          <input type="hidden" name="range" value="custom" />
          {category && <input type="hidden" name="cat" value={category} />}
          <input
            type="date"
            name="from"
            defaultValue={from}
            required
            aria-label={t("From")}
            className="h-8 min-w-0 flex-1 rounded-md border border-input bg-surface px-2.5 outline-none focus-visible:border-ring sm:flex-none"
          />
          <span className="text-muted-foreground">{t("to")}</span>
          <input
            type="date"
            name="to"
            defaultValue={to}
            required
            aria-label={t("To")}
            className="h-8 min-w-0 flex-1 rounded-md border border-input bg-surface px-2.5 outline-none focus-visible:border-ring sm:flex-none"
          />
          <button type="submit" className="h-8 shrink-0 rounded-md bg-primary px-3.5 text-xs font-medium text-primary-foreground hover:bg-accent-hover">
            {t("Apply")}
          </button>
        </form>
      )}
    </div>
  );
}
