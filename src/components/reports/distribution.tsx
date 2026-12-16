"use client";

import { useState } from "react";
import { useT } from "@/lib/i18n/client";
import { useWidth } from "./use-width";

/**
 * A small single-series column chart for a distribution (hour of day, weekday): one
 * hue, no y axis — the peak is named in the card's description and every column
 * carries its value on hover and focus.
 */
export function Distribution({
  values,
  labels,
  titles,
  labelEvery = 1,
  height = 120,
}: {
  values: number[];
  labels: string[];
  /** Tooltip heading per column ("21:00–22:00", "Mondays"). */
  titles: string[];
  labelEvery?: number;
  height?: number;
}) {
  const tr = useT();
  const [ref, width] = useWidth<HTMLDivElement>(320);
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(1, ...values);
  const BOTTOM = 18;
  const TOP = 4;
  const plotH = height - BOTTOM - TOP;
  const band = width / values.length;
  const barW = Math.max(3, Math.min(24, band * 0.7));
  const base = TOP + plotH;

  return (
    <div ref={ref} className="relative w-full min-w-0" style={{ height }} onMouseLeave={() => setHover(null)}>
      <svg width={width} height={height} className="absolute top-0 left-0 block text-[10px]" role="img" aria-label={titles.map((t, i) => `${t}: ${tr.duration(values[i])}`).join(", ")}>
        <line x1={0} x2={width} y1={base} y2={base} stroke="var(--viz-axis)" />
        {values.map((v, i) => {
          const h = (v / max) * plotH;
          const x = i * band + (band - barW) / 2;
          const r = Math.min(3, h, barW / 2);
          return (
            <g key={i} opacity={hover != null && hover !== i ? 0.45 : 1}>
              {h > 0 && (
                <path
                  d={`M${x},${base} v${-(h - r)} a${r},${r} 0 0 1 ${r},${-r} h${barW - 2 * r} a${r},${r} 0 0 1 ${r},${r} v${h - r} z`}
                  fill="var(--viz-series)"
                />
              )}
              <rect
                x={i * band}
                y={TOP}
                width={band}
                height={plotH}
                fill="transparent"
                tabIndex={0}
                aria-label={`${titles[i]}: ${tr.duration(v)}`}
                onMouseEnter={() => setHover(i)}
                onFocus={() => setHover(i)}
                onBlur={() => setHover(null)}
                className="outline-none"
              />
              {i % labelEvery === 0 && (
                <text x={x + barW / 2} y={height - 4} textAnchor="middle" fill="var(--viz-muted)">
                  {labels[i]}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      {hover != null && (
        <div
          className="pointer-events-none absolute z-10 w-max rounded-md bg-popover px-2.5 py-1.5 text-xs text-popover-foreground shadow-lg ring-1 ring-foreground/10"
          style={{
            left: Math.min(Math.max(hover * band + band / 2, 60), width - 60),
            top: Math.max(0, base - (values[hover] / max) * plotH - 8),
            transform: "translate(-50%, -100%)",
          }}
        >
          <span className="font-semibold tabular-nums">{tr.duration(values[hover])}</span>
          <span className="ml-1.5 text-muted-foreground">{titles[hover]}</span>
        </div>
      )}
    </div>
  );
}
