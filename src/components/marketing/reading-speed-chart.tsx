/**
 * Pure-SVG editorial chart showing how reading speed changes over months of logging
 * visual novels and books in characters per hour.
 */

interface SpeedPoint {
  label: string;
  charsPerHour: number;
  note: string;
}

const SAMPLE_SPEEDS: SpeedPoint[] = [
  { label: "Month 1", charsPerHour: 4200, note: "Yotsuba&! + manga" },
  { label: "Month 2", charsPerHour: 5100, note: "First easy VN" },
  { label: "Month 3", charsPerHour: 6400, note: "Fewer lookups" },
  { label: "Month 5", charsPerHour: 7900, note: "Light novel slice of life" },
  { label: "Month 7", charsPerHour: 9500, note: "Full voice off" },
  { label: "Month 9", charsPerHour: 11400, note: "Comfortable pacing" },
];

export function ReadingSpeedChart() {
  const w = 480;
  const h = 216;
  const pad = { top: 18, right: 20, bottom: 28, left: 42 };
  const plotW = w - pad.left - pad.right;
  const plotH = h - pad.top - pad.bottom;
  const minY = 2000;
  const maxY = 13000;

  const points = SAMPLE_SPEEDS.map((pt, i) => {
    const x = pad.left + (i / (SAMPLE_SPEEDS.length - 1)) * plotW;
    const y = pad.top + plotH - ((pt.charsPerHour - minY) / (maxY - minY)) * plotH;
    return { ...pt, x, y };
  });

  const linePath = points.map((p, i) => `${i === 0 ? "M" : "L"} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(" ");
  const areaPath = `${linePath} L ${points[points.length - 1].x.toFixed(1)} ${(pad.top + plotH).toFixed(1)} L ${points[0].x.toFixed(1)} ${(pad.top + plotH).toFixed(1)} Z`;
  const gridTicks = [4000, 8000, 12000];

  return (
    <div className="flex flex-col justify-between rounded-lg border border-border bg-surface p-4 sm:p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <p className="text-sm font-semibold text-foreground">Reading speed</p>
          <p className="text-xs text-muted-foreground">Characters per hour across VNs &amp; novels</p>
        </div>
        <p className="font-mono text-sm font-medium text-primary tabular-nums">4.2k → 11.4k / h</p>
      </div>

      <div className="mt-3">
        <svg viewBox={`0 0 ${w} ${h}`} role="img" aria-label="Sample reading speed growth from 4,200 to 11,400 characters per hour" className="w-full overflow-visible">
          <defs>
            <linearGradient id="speed-area" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--primary)" stopOpacity="0.22" />
              <stop offset="100%" stopColor="var(--primary)" stopOpacity="0.01" />
            </linearGradient>
          </defs>

          {gridTicks.map((val) => {
            const y = pad.top + plotH - ((val - minY) / (maxY - minY)) * plotH;
            return (
              <g key={val}>
                <line x1={pad.left} x2={w - pad.right} y1={y} y2={y} stroke="var(--viz-grid)" strokeDasharray="3 3" />
                <text
                  x={pad.left - 8}
                  y={y + 3.5}
                  textAnchor="end"
                  className="fill-[var(--viz-muted)] font-mono text-[10px]"
                >
                  {(val / 1000).toFixed(0)}k
                </text>
              </g>
            );
          })}

          <path d={areaPath} fill="url(#speed-area)" />
          <path d={linePath} fill="none" stroke="var(--primary)" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round" />

          {points.map((p, idx) => (
            <g key={p.label}>
              <circle
                cx={p.x}
                cy={p.y}
                r={idx === points.length - 1 ? 4.5 : 3.25}
                fill={idx === points.length - 1 ? "var(--primary)" : "var(--surface)"}
                stroke="var(--primary)"
                strokeWidth="2"
              />
              <text
                x={p.x}
                y={h - 6}
                textAnchor="middle"
                className="fill-[var(--viz-muted)] font-mono text-[10px]"
              >
                {p.label}
              </text>
            </g>
          ))}
        </svg>
      </div>

      <p className="mt-2 border-t border-border/70 pt-2.5 text-xs text-muted-foreground">
        Computed automatically when you log characters or connect the texthooker.
      </p>
    </div>
  );
}
