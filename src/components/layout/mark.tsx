import type { CSSProperties } from "react";
import { BRAND_SEAL_GRID, BRAND_SEAL_RAMP } from "@/lib/brand";
import { cn } from "@/lib/utils";

/**
 * The favicon's mark (src/app/icon.tsx) reused as an inline logo glyph — the
 * 5x5 ascending diagonal heatmap grid ("a streak building"). Active cells keep the
 * fixed vermillion ramp from icon.tsx; empty cells use --mark-empty so they sit
 * gently on warm paper (#fbfaf7) and soft graphite (#16181b).
 */
export function Mark({ size = 16, className }: { size?: number | string; className?: string }) {
  const length = typeof size === "number" ? `${size}px` : size;
  const cell = "calc(var(--mark-size) / 5.6)";
  return (
    <span
      aria-hidden
      className={cn("inline-grid shrink-0 select-none align-middle", className)}
      style={
        {
          "--mark-size": length,
          gridTemplateColumns: `repeat(5, ${cell})`,
          gridAutoRows: cell,
          gap: `calc(${cell} * 0.22)`,
        } as CSSProperties
      }
    >
      {BRAND_SEAL_GRID.flat().map((step, i) => (
        <span
          key={i}
          data-mark-cell
          style={{
            width: cell,
            height: cell,
            borderRadius: "16%",
            background: step === 0 ? "var(--mark-empty)" : BRAND_SEAL_RAMP[step - 1],
          }}
        />
      ))}
    </span>
  );
}

/** Mark + wordmark, the lockup used in every header and footer. */
export function Wordmark({
  markSize = 16,
  className,
  textClassName,
}: {
  markSize?: number | string;
  className?: string;
  textClassName?: string;
}) {
  return (
    <span className={cn("inline-flex items-center gap-2", className)}>
      <Mark size={markSize} />
      <span className={cn("tracking-[-0.02em]", textClassName)}>
        immersion<span className="text-muted-foreground/80">log</span>
      </span>
    </span>
  );
}
