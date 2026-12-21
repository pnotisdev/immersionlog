import { addDays } from "date-fns";
import { BRAND_SEAL_GRID, BRAND_SEAL_RAMP, OG_PALETTE } from "@/lib/brand";
import { dayKey, presetRange } from "@/lib/dates";
import { escapeHtml } from "@/lib/email-layout";
import { formatDuration } from "@/lib/format";
import { quantileStep } from "@/lib/heatmap-scale";
import { getAccentPreset, sanitizeProfileConfig } from "@/lib/profile-config";
import { levelFromSeconds } from "@/lib/progression";
import { getProgression } from "@/lib/progression-queries";
import { getHeatmapActivity, sumDuration } from "@/lib/queries";
import { getPublicUser } from "@/lib/ranking-queries";
import { USERNAME_RE } from "@/lib/username";

/*
 * Embeddable stats card: /u/<username>/card.svg, for GitHub READMEs, forum signatures,
 * blogs and anywhere else that takes an image. Public profiles only. Plain SVG with
 * system fonts (no external requests from inside the image, which GitHub's image proxy
 * and most forums would block anyway). ?theme=light for light backgrounds.
 */

const THEMES = {
  dark: {
    bg: OG_PALETTE.bg,
    surface: OG_PALETTE.surface,
    border: OG_PALETTE.border,
    ink: OG_PALETTE.ink,
    dim: "#8A8E95",
    accent: OG_PALETTE.accent,
    empty: OG_PALETTE.surface2,
    sealEmpty: OG_PALETTE.sealEmpty,
    reading: OG_PALETTE.reading,
    listening: OG_PALETTE.listening,
    ramp: OG_PALETTE.heatmapDark.slice(1),
  },
  light: {
    bg: "#FFFFFF",
    surface: "#F7F8FA",
    border: "#E2E5EA",
    ink: "#17191C",
    dim: "#6E747E",
    accent: OG_PALETTE.accentDim,
    empty: OG_PALETTE.heatmapLight[0],
    sealEmpty: "#E2E5EA",
    reading: "#E2733F",
    listening: "#23A57A",
    ramp: OG_PALETTE.heatmapLight.slice(1),
  },
};

const WEEKS = 26;
const CELL = 11;
const GAP = 3;
const W = 495;
const H = 195;
const FONT = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";

function svgResponse(svg: string, status = 200) {
  return new Response(svg, {
    status,
    headers: {
      "Content-Type": "image/svg+xml; charset=utf-8",
      "Cache-Control": "public, max-age=1800, s-maxage=1800, stale-while-revalidate=86400",
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'",
    },
  });
}

function notFoundCard(theme: { bg: string; border: string; dim: string }) {
  return svgResponse(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="60" viewBox="0 0 ${W} 60"><rect x="0.5" y="0.5" width="${W - 1}" height="59" rx="10" fill="${theme.bg}" stroke="${theme.border}"/><text x="20" y="35" font-family="${FONT}" font-size="13" fill="${theme.dim}">No public immersionlog profile here.</text></svg>`,
    404,
  );
}

export async function GET(request: Request, ctx: { params: Promise<{ username: string }> }) {
  const { username } = await ctx.params;
  const mode = new URL(request.url).searchParams.get("theme") === "light" ? "light" : "dark";
  const baseTheme = THEMES[mode];
  if (!USERNAME_RE.test(username)) return notFoundCard(baseTheme);
  const u = await getPublicUser(username);
  if (!u) return notFoundCard(baseTheme);

  const cfg = sanitizeProfileConfig(u.profileConfig);
  const preset = getAccentPreset(cfg.accent);
  const accentColor = (mode === "light" ? preset.light : preset.dark) ?? baseTheme.accent;
  const theme = { ...baseTheme, accent: accentColor };

  const tz = u.timezone;
  const now = new Date();
  const month = presetRange("month", tz, now);
  const [progression, heat, monthSeconds] = await Promise.all([
    getProgression(u.id, tz, now, u.streakGraceEnabled),
    getHeatmapActivity(u.id, tz, now),
    sumDuration(u.id, month.from, month.to),
  ]);

  const byDay = new Map(heat.days.map(([k, s]) => [k, s]));
  const todayDate = new Date(`${heat.today}T12:00:00Z`);
  const start = addDays(todayDate, -(todayDate.getUTCDay() + (WEEKS - 1) * 7));
  const cells: { x: number; y: number; seconds: number; future: boolean }[] = [];
  for (let w = 0; w < WEEKS; w++) {
    for (let d = 0; d < 7; d++) {
      const date = addDays(start, w * 7 + d);
      const key = dayKey(date, "UTC");
      cells.push({ x: w, y: d, seconds: byDay.get(key) ?? 0, future: key > heat.today });
    }
  }
  const step = quantileStep(cells.map((c) => c.seconds));

  const gridX = 18;
  const gridY = 82;
  const gridW = WEEKS * (CELL + GAP) - GAP;
  const rects = cells
    .filter((c) => !c.future)
    .map((c) => {
      const s = step(c.seconds);
      return `<rect x="${gridX + c.x * (CELL + GAP)}" y="${gridY + c.y * (CELL + GAP)}" width="${CELL}" height="${CELL}" rx="2.5" fill="${s === 0 ? theme.empty : theme.ramp[s - 1]}"/>`;
    })
    .join("");

  // 5x5 vermillion brand seal at (18, 18), 20x20px
  const sealRects = BRAND_SEAL_GRID.flatMap((row, r) =>
    row.map((s, c) => {
      const fill = s === 0 ? theme.sealEmpty : BRAND_SEAL_RAMP[s - 1];
      return `<rect x="${(18 + c * 4.2).toFixed(1)}" y="${(18 + r * 4.2).toFixed(1)}" width="3.3" height="3.3" rx="0.6" fill="${fill}"/>`;
    }),
  ).join("");

  const total = progression.totals.total;
  const level = levelFromSeconds(total).level;
  const readingW = total > 0 ? Math.round((progression.totals.reading / total) * gridW) : 0;
  const listeningW = total > 0 ? Math.round((progression.totals.listening / total) * gridW) : 0;
  const readingPct = total > 0 ? Math.round((progression.totals.reading / total) * 100) : 0;
  const listeningPct = total > 0 ? Math.round((progression.totals.listening / total) * 100) : 0;

  const statsX = 395;
  const stat = (label: string, value: string, y: number) =>
    `<text x="${statsX}" y="${y}" font-family="${FONT}" font-size="10.5" fill="${theme.dim}">${escapeHtml(label)}</text>` +
    `<text x="${statsX}" y="${y + 17}" font-family="${FONT}" font-size="16" font-weight="600" fill="${theme.ink}">${escapeHtml(value)}</text>`;

  const name = u.name.length > 26 ? `${u.name.slice(0, 25)}…` : u.name;
  const streakLabel = `${progression.currentStreak} ${progression.currentStreak === 1 ? "day" : "days"}`;
  const splitLabel = total > 0 ? `Reading ${readingPct}% · Listening ${listeningPct}%` : "Japanese immersion";

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${escapeHtml(`${u.name}: ${formatDuration(total)} of Japanese immersion on immersionlog`)}">
<defs><clipPath id="split-clip"><rect x="${gridX}" y="68" width="${gridW}" height="4" rx="2"/></clipPath></defs>
<rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="10" fill="${theme.bg}" stroke="${theme.border}"/>
${sealRects}
<text x="48" y="29" font-family="${FONT}" font-size="15.5" font-weight="600" fill="${theme.ink}">${escapeHtml(name)}</text>
<text x="48" y="44" font-family="${FONT}" font-size="11" fill="${theme.dim}">immersionlog.com/u/${escapeHtml(u.username ?? "")}${cfg.jlptLevel ? ` · ${escapeHtml(cfg.jlptLevel === "Native" ? "Fluent" : `JLPT ${cfg.jlptLevel}`)}` : ""}</text>
<rect x="424" y="18" width="53" height="22" rx="6" fill="${theme.surface}" stroke="${theme.border}"/>
<text x="450.5" y="33" text-anchor="middle" font-family="${FONT}" font-size="11" font-weight="600" fill="${theme.accent}">Lv. ${level}</text>
<text x="${gridX}" y="62" font-family="${FONT}" font-size="10.5" fill="${theme.dim}">${escapeHtml(splitLabel)}</text>
<g clip-path="url(#split-clip)">
<rect x="${gridX}" y="68" width="${gridW}" height="4" fill="${theme.empty}"/>
${readingW > 0 ? `<rect x="${gridX}" y="68" width="${readingW}" height="4" fill="${theme.reading}"/>` : ""}
${listeningW > 0 ? `<rect x="${gridX + readingW}" y="68" width="${listeningW}" height="4" fill="${theme.listening}"/>` : ""}
</g>
${rects}
${stat("All time", formatDuration(total), 76)}
${stat("This month", formatDuration(monthSeconds), 118)}
${stat("Streak", streakLabel, 160)}
</svg>`;
  return svgResponse(svg);
}
