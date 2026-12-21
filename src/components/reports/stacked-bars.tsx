"use client";

import { useState } from "react";
import { useT } from "@/lib/i18n/client";
import { CATEGORY_META, CATEGORY_ORDER, type Category } from "@/lib/categories";
import type { ReportBucket } from "@/lib/report";
import { hourScale, tickLabel, useWidth } from "./use-width";

const GAP = 2; // surface gap between stacked segments
const RADIUS = 4;

/** Column path with a rounded data end (top) and a square baseline. */
function topRounded(x: number, y: number, w: number, h: number) {
  const r = Math.min(RADIUS, h, w / 2);
  return `M${x},${y + h} v${-(h - r)} a${r},${r} 0 0 1 ${r},${-r} h${w - 2 * r} a${r},${r} 0 0 1 ${r},${r} v${h - r} z`;
}

/**
 * Time per day/week/month, stacked by media category: Toggl's summary chart. Columns
 * are ≤24px with a 2px surface gap between segments; hovering (or focusing) a column
 * shows every category in it, values first. The categories are listed in a legend
 * above, and every figure is also in the breakdown table below the chart.
 */
export function StackedBars({ buckets, height = 240 }: { buckets: ReportBucket[]; height?: number }) {
  const tr = useT();
  const [ref, width, svgSize] = useWidth<HTMLDivElement>(720);
  const [hover, setHover] = useState<number | null>(null);
  const { max, ticks } = hourScale(Math.max(0, ...buckets.map((b) => b.total)));
  const hasSub = buckets.some((b) => b.sublabel);

  const LEFT = 34;
  const TOP = 8;
  const BOTTOM = hasSub ? 34 : 20;
  const plotH = height - TOP - BOTTOM;
  const plotW = width - LEFT;
  const band = plotW / Math.max(1, buckets.length);
  const barW = Math.max(2, Math.min(24, band * 0.62));
  const labelW = Math.max(...buckets.map((b) => b.label.length), 1) * 6.5 + 10;
  const labelEvery = Math.max(1, Math.ceil(labelW / band));
  const y = (sec: number) => TOP + plotH - (sec / 3600 / max) * plotH;
  const base = TOP + plotH;

  const hovered = hover != null ? buckets[hover] : null;
  const tipLeft = hover != null ? LEFT + hover * band + band / 2 : 0;

  return (
    <div ref={ref} className="relative w-full min-w-0" style={{ height }} onMouseLeave={() => setHover(null)}>
      <svg {...svgSize(height)} className="absolute top-0 left-0 block overflow-visible text-[11px]" role="img" aria-label={tr("Time per period, by category")}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={LEFT} x2={width} y1={y(t * 3600)} y2={y(t * 3600)} stroke={t === 0 ? "var(--viz-axis)" : "var(--viz-grid)"} strokeWidth={1} />
            <text x={LEFT - 8} y={y(t * 3600) + 4} textAnchor="end" fill="var(--viz-muted)" className="tabular-nums">
              {tr.locale === "ja" ? tickLabel(t).replace(/h$/, "時間") : tickLabel(t)}
            </text>
          </g>
        ))}
        {buckets.map((b, i) => {
          const x = LEFT + i * band + (band - barW) / 2;
          const cats = CATEGORY_ORDER.filter((c) => (b.byCategory[c] ?? 0) > 0);
          let cursor = base;
          const dim = hover != null && hover !== i;
          return (
            <g key={b.key} opacity={dim ? 0.45 : 1} style={{ transition: "opacity 120ms" }}>
              {cats.map((c, ci) => {
                const h = (b.byCategory[c]! / 3600 / max) * plotH;
                const top = cursor - h;
                const isTop = ci === cats.length - 1;
                const drawH = isTop ? h : Math.max(0, h - (h > GAP + 1 ? GAP : 0));
                const drawTop = isTop ? top : cursor - drawH;
                cursor = top;
                if (drawH <= 0) return null;
                return isTop ? (
                  <path key={c} d={topRounded(x, drawTop, barW, drawH)} fill={CATEGORY_META[c].color} />
                ) : (
                  <rect key={c} x={x} y={drawTop} width={barW} height={drawH} fill={CATEGORY_META[c].color} />
                );
              })}
              {/* Hit target: the whole band, not just the painted bar. */}
              <rect
                x={LEFT + i * band}
                y={TOP}
                width={band}
                height={plotH}
                fill="transparent"
                tabIndex={b.future ? -1 : 0}
                aria-label={`${b.title}: ${tr.duration(b.total)}`}
                onMouseEnter={() => setHover(i)}
                onFocus={() => setHover(i)}
                onBlur={() => setHover(null)}
                className="outline-none"
              />
              {i % labelEvery === 0 && (
                <text
                  x={x + barW / 2}
                  y={base + 15}
                  textAnchor="middle"
                  fill={b.current ? "var(--foreground)" : "var(--viz-muted)"}
                  fontWeight={b.current ? 600 : 400}
                >
                  {b.label}
                  {b.sublabel && (
                    <tspan x={x + barW / 2} dy={13} fill="var(--viz-muted)" fontWeight={400}>
                      {b.sublabel}
                    </tspan>
                  )}
                </text>
              )}
            </g>
          );
        })}
      </svg>

      {hovered && !hovered.future && (
        <div
          className="pointer-events-none absolute z-10 w-max min-w-40 rounded-lg bg-popover px-3 py-2.5 text-xs text-popover-foreground shadow-lg ring-1 ring-foreground/10"
          style={{
            left: Math.min(Math.max(tipLeft, 90), width - 90),
            top: Math.max(0, y(hovered.total) - 12),
            transform: "translate(-50%, -100%)",
          }}
        >
          <p className="font-medium">{hovered.title}</p>
          <p className="mt-0.5 flex items-baseline justify-between gap-6">
            <span className="text-muted-foreground">{tr("Total")}</span>
            <span className="font-semibold tabular-nums">{tr.duration(hovered.total)}</span>
          </p>
          {CATEGORY_ORDER.filter((c) => (hovered.byCategory[c] ?? 0) > 0)
            .reverse()
            .map((c: Category) => (
              <p key={c} className="mt-1 flex items-center gap-2">
                <span className="h-0.5 w-3 shrink-0 rounded-full" style={{ background: CATEGORY_META[c].color }} aria-hidden />
                <span className="flex-1 text-muted-foreground">{tr(CATEGORY_META[c].label)}</span>
                <span className="font-semibold tabular-nums">{tr.duration(hovered.byCategory[c]!)}</span>
              </p>
            ))}
        </div>
      )}
    </div>
  );
}

/** Legend for the stacked chart: every category present, in stack order (top first). */
export function CategoryLegend({ categories }: { categories: Category[] }) {
  const tr = useT();
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-muted-foreground">
      {CATEGORY_ORDER.filter((c) => categories.includes(c))
        .reverse()
        .map((c) => (
          <li key={c} className="flex items-center gap-1.5">
            <span className="size-2.5 rounded-[3px]" style={{ background: CATEGORY_META[c].color }} aria-hidden />
            {tr(CATEGORY_META[c].label)}
          </li>
        ))}
    </ul>
  );
}
