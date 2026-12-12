import type { MediaType } from "@/db/schema";
import { typeBg } from "@/lib/categories";
import { formatDuration } from "@/lib/format";
import { MEDIA_TYPE_META } from "@/lib/media";
import { cn } from "@/lib/utils";

export interface TypeRow {
  mediaType: MediaType;
  seconds: number;
  count?: number;
}

/**
 * Per-medium time, in each medium's category colour — the same colour it has in
 * Reports, so anime is the same purple everywhere. A dot carries the colour beside the
 * name, so it never depends on the 3px bar alone.
 */
export function TypeBars({ rows, limit = 7 }: { rows: TypeRow[]; limit?: number }) {
  if (rows.length === 0) return <p className="text-sm text-muted-foreground">Nothing logged yet.</p>;
  const max = Math.max(...rows.map((r) => r.seconds), 1);

  return (
    <ul className="grid gap-3">
      {rows.slice(0, limit).map((r) => (
        <li key={r.mediaType} className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3 text-sm">
          <span className="flex min-w-0 items-center gap-2">
            <span className={cn("size-2 shrink-0 rounded-full", typeBg(r.mediaType))} aria-hidden />
            <span className="truncate">{MEDIA_TYPE_META[r.mediaType].label}</span>
          </span>
          <span className="text-muted-foreground tabular-nums">{formatDuration(r.seconds)}</span>
          <div className="col-span-2 mt-1 h-[3px] overflow-hidden rounded-full bg-[var(--viz-seq-0)]">
            <div className={cn("h-full rounded-full", typeBg(r.mediaType))} style={{ width: `${Math.max(2, (r.seconds / max) * 100)}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}
