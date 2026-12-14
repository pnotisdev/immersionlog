"use client";

import Link from "next/link";
import { useState } from "react";
import type { MediaType } from "@/db/schema";
import { CATEGORY_META, CATEGORY_ORDER, typeColor, type Category } from "@/lib/categories";
import { formatDuration, pluralize } from "@/lib/format";
import { MEDIA_TYPE_META } from "@/lib/media";
import type { TitleTotal } from "@/lib/report";
import { mediaPath } from "@/lib/title-path";
import { cn } from "@/lib/utils";

type Tab = "categories" | "types" | "titles";

function pct(part: number, total: number) {
  if (total <= 0) return "0%";
  const p = (part / total) * 100;
  return p > 0 && p < 1 ? "<1%" : `${Math.round(p)}%`;
}

/**
 * Where the time went, Toggl's project table for immersion: a thin segmented bar of
 * the whole, then a row per category, media type or title with its time and share.
 * The rows are the table view of the stacked chart above, so every value the chart
 * only shows on hover is readable here too.
 */
export function Breakdown({
  total,
  categories,
  types,
  titles,
}: {
  total: number;
  categories: { category: Category; seconds: number; sessions: number }[];
  types: { mediaType: MediaType; seconds: number; sessions: number }[];
  titles: TitleTotal[];
}) {
  const [tab, setTab] = useState<Tab>("categories");
  const [showAll, setShowAll] = useState(false);
  const segments = CATEGORY_ORDER.map((c) => categories.find((x) => x.category === c)).filter(Boolean) as typeof categories;

  const rows =
    tab === "categories"
      ? categories.map((c) => ({
          key: c.category,
          name: CATEGORY_META[c.category].label,
          color: CATEGORY_META[c.category].color,
          seconds: c.seconds,
          sub: pluralize(c.sessions, "session"),
          href: null as string | null,
          cover: undefined as string | null | undefined,
        }))
      : tab === "types"
        ? types.map((t) => ({
            key: t.mediaType,
            name: MEDIA_TYPE_META[t.mediaType].label,
            color: typeColor(t.mediaType),
            seconds: t.seconds,
            sub: pluralize(t.sessions, "session"),
            href: null,
            cover: undefined,
          }))
        : titles.map((t) => ({
            key: t.key,
            name: t.title,
            color: typeColor(t.mediaType),
            seconds: t.seconds,
            sub: `${MEDIA_TYPE_META[t.mediaType].label} · ${pluralize(t.sessions, "session")}`,
            href: t.mediaItemId ? mediaPath({ id: t.mediaItemId, slug: t.slug }) : null,
            cover: t.coverUrl,
          }));
  const limit = 10;
  const shown = showAll ? rows : rows.slice(0, limit);
  const max = Math.max(1, ...rows.map((r) => r.seconds));

  return (
    // A container, so the bar column only shows where the table is wide enough for it
    // (the Reports page, not a narrow card) and never squeezes the names.
    <div className="@container grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="tablist" aria-label="Group by" className="flex rounded-md bg-muted p-0.5">
          {(
            [
              ["categories", "Categories"],
              ["types", "Types"],
              ["titles", "Titles"],
            ] as const
          ).map(([t, l]) => (
            <button
              key={t}
              type="button"
              role="tab"
              aria-selected={tab === t}
              onClick={() => {
                setTab(t);
                setShowAll(false);
              }}
              className={cn(
                "h-7 rounded-[5px] px-3 text-xs font-medium transition-colors",
                tab === t ? "bg-surface text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {l}
            </button>
          ))}
        </div>
      </div>

      {/* The whole, split: thin, no text — the rows below carry the figures. */}
      <div className="flex h-2 w-full gap-0.5 overflow-hidden rounded-full" role="img" aria-label="Share of time by category">
        {segments.map((s) => (
          <div
            key={s.category}
            className="h-full first:rounded-l-full last:rounded-r-full"
            style={{ width: `${(s.seconds / total) * 100}%`, background: CATEGORY_META[s.category].color }}
            title={`${CATEGORY_META[s.category].label}: ${pct(s.seconds, total)}`}
          />
        ))}
      </div>

      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-border text-left text-xs text-muted-foreground">
            <th className="pb-2 font-medium">{tab === "titles" ? "Title" : tab === "types" ? "Type" : "Category"}</th>
            <th className="hidden pb-2 font-medium @lg:table-cell" aria-hidden />
            <th className="pb-2 text-right font-medium">Time</th>
            <th className="w-14 pb-2 text-right font-medium">Share</th>
          </tr>
        </thead>
        <tbody>
          {shown.map((r) => (
            <tr key={r.key} className="border-b border-border/70 last:border-0">
              <td className="max-w-0 py-2 pr-3">
                <div className="flex min-w-0 items-center gap-2.5">
                  {r.cover !== undefined ? (
                    <span className="relative h-8 w-[22px] shrink-0 overflow-hidden rounded-[3px] bg-muted">
                      {r.cover && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={r.cover} alt="" className="h-full w-full object-cover" loading="lazy" />
                      )}
                    </span>
                  ) : (
                    <span className="size-2.5 shrink-0 rounded-[3px]" style={{ background: r.color }} aria-hidden />
                  )}
                  <span className="min-w-0">
                    {r.href ? (
                      <Link href={r.href} className="block truncate font-medium hover:underline">
                        {r.name}
                      </Link>
                    ) : (
                      <span className="block truncate font-medium">{r.name}</span>
                    )}
                    <span className="block truncate text-xs text-muted-foreground">{r.sub}</span>
                  </span>
                </div>
              </td>
              <td className="hidden w-[30%] py-2 pr-4 @lg:table-cell">
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--viz-seq-0)]">
                  <div className="h-full rounded-full" style={{ width: `${Math.max(1.5, (r.seconds / max) * 100)}%`, background: r.color }} />
                </div>
              </td>
              <td className="py-2 text-right font-medium whitespace-nowrap tabular-nums">{formatDuration(r.seconds)}</td>
              <td className="py-2 text-right text-muted-foreground tabular-nums">{pct(r.seconds, total)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length > limit && (
        <button type="button" onClick={() => setShowAll((v) => !v)} className="justify-self-start text-xs font-medium text-muted-foreground hover:text-foreground">
          {showAll ? "Show fewer" : `Show all ${rows.length}`}
        </button>
      )}
    </div>
  );
}
