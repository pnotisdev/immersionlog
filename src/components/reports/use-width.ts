"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Width of the wrapping element, measured after mount so an SVG chart renders 1:1 (no
 * viewBox text scaling). The SVG must be out of flow (absolute) or its own width would
 * hold the container open and the measurement could never shrink.
 *
 * Spread `svgSize(height)` on the SVG: until the first measurement it scales the chart
 * down to the container instead of drawing it at the fallback width, which on a phone or
 * a slow page ran out of its card and off the screen.
 */
export function useWidth<T extends HTMLElement>(fallback: number) {
  const ref = useRef<T>(null);
  const [measured, setWidth] = useState<number | null>(null);
  const width = measured ?? fallback;
  const svgSize = (height: number) =>
    measured != null
      ? { width, height }
      : { width: "100%", height, viewBox: `0 0 ${width} ${height}`, preserveAspectRatio: "xMinYMax meet" };
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setWidth(Math.max(200, Math.floor(entry.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width, svgSize] as const;
}

/** A clean round ceiling in hours for a y axis, and the ticks to draw on it. */
export function hourScale(maxSeconds: number): { max: number; ticks: number[] } {
  const h = maxSeconds / 3600;
  const steps = [0.5, 1, 2, 3, 4, 6, 8, 10, 12, 16, 20, 24, 30, 40, 50, 60, 80, 100, 120, 160, 200, 300, 400, 500, 750, 1000];
  const max = steps.find((s) => s >= h) ?? Math.ceil(h / 100) * 100;
  const ticks = max <= 1 ? [0, max / 2, max] : [0, max / 4, max / 2, (max * 3) / 4, max];
  return { max, ticks };
}

export function tickLabel(hours: number): string {
  if (hours === 0) return "0";
  if (hours < 1) return `${Math.round(hours * 60)}m`;
  return Number.isInteger(hours) ? `${hours}h` : `${hours.toFixed(1)}h`;
}
