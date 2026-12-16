import { getT } from "@/lib/i18n/server";
import type { KanjiGroup } from "@/lib/kanji";

const W = 400;
const H = 190;
const CELL = 46;
const GAP = 8;

/**
 * A group's cover: a field of neutral kanji tiles behind a single group badge.
 * Uses semantic theme variables so it blends into the paper-and-ink notebook palette in both light and dark modes.
 */
export async function KanjiCover({ group, className }: { group: KanjiGroup; className?: string }) {
  const tr = await getT();
  const cols = Math.ceil(W / (CELL + GAP)) + 1;
  const rows = Math.ceil(H / (CELL + GAP)) + 1;
  const pool = group.kanji.slice(0, 120);

  const tiles: { x: number; y: number; c: string }[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const ch = pool[(r * 17 + c * 5) % pool.length];
      tiles.push({ x: c * (CELL + GAP) - (r % 2) * 24, y: r * (CELL + GAP) - 10, c: ch.c });
    }
  }
  const font = "var(--font-sans), system-ui, sans-serif";
  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid slice" role="img" aria-label={tr("{title} kanji", { title: group.title })} className={className}>
      <rect width={W} height={H} fill="var(--surface-2)" />
      {tiles.map((t, i) => (
        <g key={i}>
          <rect x={t.x} y={t.y} width={CELL} height={CELL} rx={8} fill="var(--surface)" stroke="var(--border)" strokeWidth={1} />
          <text x={t.x + CELL / 2} y={t.y + CELL / 2 + 8} textAnchor="middle" fontSize={23} fill="var(--muted-foreground)" fillOpacity={0.55} fontFamily={font}>
            {t.c}
          </text>
        </g>
      ))}
      <g transform={`translate(${W / 2 - 42} ${H / 2 - 42})`}>
        <rect width={84} height={84} rx={14} fill="var(--primary)" />
        <text
          x={42}
          y={54}
          textAnchor="middle"
          fontSize={group.badge.length > 2 ? 30 : 34}
          fontWeight={700}
          fill="var(--primary-foreground)"
          fontFamily={font}
        >
          {group.badge}
        </text>
      </g>
    </svg>
  );
}
