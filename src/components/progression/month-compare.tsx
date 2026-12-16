import { getT } from "@/lib/i18n/server";
import type { Translate } from "@/lib/i18n";
import { percentChange } from "@/lib/progression";
import type { GroupTotals } from "@/lib/progression-queries";
import { StatStrip, type StripStat } from "@/components/stats/stat-strip";

const ROWS: { label: string; key: keyof GroupTotals }[] = [
  { label: "Reading", key: "reading" },
  { label: "Listening", key: "listening" },
  { label: "Total", key: "total" },
];

function delta(cur: number, prev: number, prevLabel: string, t: Translate): StripStat["delta"] {
  const pct = percentChange(cur, prev);
  if (pct === null) return undefined;
  // Colour by the figure shown, so a rounded "0%" never reads as a gain or a loss.
  const r = Math.round(pct);
  return { label: t("{sign}{r}% vs {prevLabel}", { sign: r > 0 ? "+" : r < 0 ? "−" : "", r: Math.abs(r), prevLabel }), direction: r > 0 ? "up" : r < 0 ? "down" : "flat" };
}

/** Reading / listening / total this month against the same period last month — the
 * shared stat strip, not a trio of icon-badge cards (redesign.md §3.1 / ai-slop.md #18). */
export async function MonthCompare({
  current,
  previous,
  previousLabel,
}: {
  current: GroupTotals;
  previous: GroupTotals;
  /** The like-for-like slice it's measured against, e.g. "Oct 1 – 15". */
  previousLabel?: string;
}) {
  const t = await getT();
  return (
    <StatStrip
      stats={ROWS.map((r) => ({
        label: t(r.label),
        value: t.duration(current[r.key]),
        delta: delta(current[r.key], previous[r.key], previousLabel ?? t("last month"), t),
      }))}
    />
  );
}
