import { getT } from "@/lib/i18n/server";
import type { GrammarDeck } from "@/lib/grammar/types";

const W = 400;
const H = 190;
const TILE_H = 34;
const GAP = 10;
const ROW = TILE_H + GAP;

/** Wide characters take about a full em; the rest about half. Good enough to size a tile around a pattern. */
function textWidth(s: string, size: number): number {
  let w = 0;
  for (const ch of s) w += ch.charCodeAt(0) > 0x2000 ? size : size * 0.55;
  return w;
}

/**
 * A deck's cover: rows of neutral tiles drawn from patterns in the deck behind a single level badge.
 * Uses semantic theme variables so it matches the paper-and-ink notebook UI in both light and dark modes.
 */
export async function DeckCover({ deck, className }: { deck: GrammarDeck; className?: string }) {
  const tr = await getT();
  const patterns = deck.points.map((p) => p.title.replace(/^〜/, "")).filter((t) => t.length > 0 && t.length <= 8);
  const size = 15;

  const rows: { x: number; y: number; w: number; text: string }[] = [];
  for (let r = 0; r < Math.ceil(H / ROW) + 1; r++) {
    let x = -((r * 53) % 110);
    for (let i = 0; x < W && patterns.length > 0; i++) {
      const text = patterns[(r * 11 + i * 3) % patterns.length];
      const w = Math.round(textWidth(text, size) + 28);
      rows.push({ x, y: r * ROW - 12, w, text });
      x += w + GAP;
    }
  }

  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid slice" role="img" aria-label={tr("{level} grammar", { level: deck.level })} className={className}>
      <rect width={W} height={H} fill="var(--surface-2)" />
      {rows.map((t, i) => (
        <g key={i}>
          <rect x={t.x} y={t.y} width={t.w} height={TILE_H} rx={8} fill="var(--surface)" stroke="var(--border)" strokeWidth={1} />
          <text
            x={t.x + t.w / 2}
            y={t.y + TILE_H / 2 + 5}
            textAnchor="middle"
            fontSize={size}
            fill="var(--muted-foreground)"
            fillOpacity={0.55}
            fontFamily="var(--font-sans), system-ui, sans-serif"
          >
            {t.text}
          </text>
        </g>
      ))}
      <g transform={`translate(${W / 2 - 42} ${H / 2 - 42})`}>
        <rect width={84} height={84} rx={14} fill="var(--primary)" />
        <text
          x={42}
          y={39}
          textAnchor="middle"
          fontSize={28}
          fontWeight={700}
          fill="var(--primary-foreground)"
          fontFamily="var(--font-sans), system-ui, sans-serif"
        >
          {deck.level}
        </text>
        <text
          x={42}
          y={66}
          textAnchor="middle"
          fontSize={19}
          fontWeight={600}
          fill="var(--primary-foreground)"
          fillOpacity={0.9}
          fontFamily="var(--font-sans), system-ui, sans-serif"
        >
          文法
        </text>
      </g>
    </svg>
  );
}
