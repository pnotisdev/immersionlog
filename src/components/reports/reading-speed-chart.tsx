"use client";

import { useState } from "react";
import { typeColor } from "@/lib/categories";
import { formatCompact, formatDuration, formatNumber } from "@/lib/format";
import { MEDIA_TYPE_META } from "@/lib/media";
import type { ReadingInsights } from "@/lib/report-insights";
import { useWidth } from "./use-width";

export function ReadingSpeedChart({ insights }: { insights: ReadingInsights }) {
  const [ref, width] = useWidth<HTMLDivElement>(480);
  const [hover, setHover] = useState<number | null>(null);

  const pts = insights.trend;
  const height = 148;
  const PAD_X = 18;
  const TOP = 16;
  const BOTTOM = 24;
  const plotW = Math.max(120, width - PAD_X * 2);
  const plotH = height - TOP - BOTTOM;
  const maxRate = Math.max(1000, ...pts.map((p) => p.charsPerHour));

  const coords = pts.map((p, i) => {
    const x = pts.length === 1 ? PAD_X + plotW / 2 : PAD_X + (i / (pts.length - 1)) * plotW;
    const y = TOP + plotH - (p.charsPerHour / maxRate) * plotH;
    return { x, y, point: p };
  });

  const linePath = coords.map((c, i) => `${i === 0 ? "M" : "L"}${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(" ");
  const areaPath =
    coords.length >= 2
      ? `${linePath} L${coords[coords.length - 1].x.toFixed(1)},${(TOP + plotH).toFixed(1)} L${coords[0].x.toFixed(1)},${(TOP + plotH).toFixed(1)} Z`
      : "";

  const labelStep = Math.max(1, Math.ceil(pts.length / 7));

  return (
    <div className="grid gap-5">
      {pts.length >= 2 && (
        <div ref={ref} className="relative w-full min-w-0" style={{ height }} onMouseLeave={() => setHover(null)}>
          <svg
            width={width}
            height={height}
            className="absolute top-0 left-0 block text-[10px]"
            role="img"
            aria-label="Reading speed trend in characters per hour"
          >
            <line x1={PAD_X} x2={width - PAD_X} y1={TOP + plotH} y2={TOP + plotH} stroke="var(--viz-axis)" />
            <line
              x1={PAD_X}
              x2={width - PAD_X}
              y1={TOP + plotH / 2}
              y2={TOP + plotH / 2}
              stroke="var(--viz-grid)"
              strokeDasharray="3 3"
            />
            {areaPath && <path d={areaPath} fill="var(--viz-series)" opacity={0.12} />}
            <path d={linePath} fill="none" stroke="var(--viz-series)" strokeWidth={2} strokeLinejoin="round" />

            {coords.map((c, i) => {
              const showLabel = i % labelStep === 0 || i === coords.length - 1;
              return (
                <g key={c.point.key}>
                  {showLabel && (
                    <text x={c.x} y={height - 5} textAnchor="middle" fill="var(--viz-muted)">
                      {c.point.label}
                    </text>
                  )}
                  <circle
                    cx={c.x}
                    cy={c.y}
                    r={hover === i ? 4.5 : 3}
                    fill="var(--viz-series)"
                    stroke="var(--surface)"
                    strokeWidth={1.5}
                  />
                  <rect
                    x={Math.max(0, c.x - plotW / Math.max(2, coords.length * 2))}
                    y={0}
                    width={plotW / Math.max(1, coords.length)}
                    height={TOP + plotH}
                    fill="transparent"
                    tabIndex={0}
                    aria-label={`${c.point.title}: ${formatNumber(c.point.charsPerHour)} chars/h`}
                    onMouseEnter={() => setHover(i)}
                    onFocus={() => setHover(i)}
                    onBlur={() => setHover(null)}
                    className="outline-none"
                  />
                </g>
              );
            })}
          </svg>

          {hover != null && coords[hover] && (
            <div
              className="pointer-events-none absolute z-10 w-max rounded-md bg-popover px-2.5 py-1.5 text-xs text-popover-foreground shadow-lg ring-1 ring-foreground/10"
              style={{
                left: Math.min(Math.max(coords[hover].x, 76), width - 76),
                top: Math.max(4, coords[hover].y - 10),
                transform: "translate(-50%, -100%)",
              }}
            >
              <span className="font-semibold tabular-nums">{formatNumber(coords[hover].point.charsPerHour)} chars/h</span>
              <span className="ml-1.5 text-muted-foreground">
                {coords[hover].point.title} · {formatCompact(coords[hover].point.characters)} chars
              </span>
            </div>
          )}
        </div>
      )}

      {insights.byMedium.length > 0 && (
        <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
          {insights.byMedium.map((m) => (
            <div key={m.mediaType} className="rounded-lg border border-border bg-background/50 px-3.5 py-2.5">
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <span className="size-2 rounded-full" style={{ background: typeColor(m.mediaType) }} aria-hidden />
                <span>{MEDIA_TYPE_META[m.mediaType].label}</span>
              </div>
              <p className="mt-1 text-base font-semibold tabular-nums">
                {m.charsPerHour != null
                  ? `${formatCompact(m.charsPerHour)} chars/h`
                  : m.pagesPerHour != null
                    ? `${m.pagesPerHour} pages/h`
                    : formatDuration(m.seconds)}
              </p>
              <p className="mt-0.5 text-[11px] text-dim tabular-nums">
                {m.characters > 0 && `${formatCompact(m.characters)} chars`}
                {m.characters > 0 && m.pages > 0 && " · "}
                {m.pages > 0 && `${formatNumber(m.pages)} pages`}
                {" · "}
                {formatDuration(m.seconds)}
              </p>
            </div>
          ))}
        </div>
      )}

      {(insights.totalCharacters > 0 || insights.lookups.count > 0) && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-3 text-xs text-muted-foreground">
          {insights.totalCharacters > 0 && (
            <p>
              <span className="font-medium text-foreground tabular-nums">{formatNumber(insights.totalCharacters)}</span>{" "}
              characters read (approx.{" "}
              <span className="font-medium text-foreground tabular-nums">{insights.novelEquivalents.toFixed(1)}</span> light novels)
            </p>
          )}
          {insights.lookups.count > 0 && (
            <p className="tabular-nums">
              <span className="font-medium text-foreground">{formatNumber(insights.lookups.count)}</span> dictionary lookups
              {insights.lookups.perMinute != null && ` · ${insights.lookups.perMinute}/min`}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
