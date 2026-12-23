import type { NextRequest } from "next/server";
import { ImageResponse } from "next/og";
import { getSeasonalBingo } from "@/lib/bingo-queries";
import { OG_PALETTE } from "@/lib/brand";
import { cardRateLimited, fetchJapaneseFont, resolveCardUser, truncateText } from "@/lib/og-media";
import { OgWordmark } from "@/lib/og-seal";
import { getAccentPreset, sanitizeProfileConfig } from "@/lib/profile-config";
import { getSiteUrl } from "@/lib/site";
import { USERNAME_RE } from "@/lib/username";

const SIZE = { width: 1080, height: 1180 };
const CELL_W = 308;
const CELL_H = 290;
const GAP = 18;

function FallbackCard(headers: Record<string, string>) {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          background: OG_PALETTE.bg,
          color: OG_PALETTE.ink,
          gap: 18,
        }}
      >
        <OgWordmark fontSize={40} sealCell={9} sealGap={3} />
        <div style={{ display: "flex", fontSize: 22, color: OG_PALETTE.muted }}>Seasonal Immersion Bingo</div>
      </div>
    ),
    { ...SIZE, headers },
  );
}

/**
 * GET /u/[username]/bingo.png — 1080×1180 exportable 3×3 Seasonal Immersion Bingo card.
 */
export async function GET(request: NextRequest, ctx: { params: Promise<{ username: string }> }) {
  const { username } = await ctx.params;
  if (!USERNAME_RE.test(username)) return new Response("Not found", { status: 404 });
  const limited = cardRateLimited(request);
  if (limited) return limited;

  const u = await resolveCardUser(username);
  const headers: Record<string, string> = {
    "Cache-Control": u && !u.publicProfile ? "private, no-store" : "public, max-age=180, stale-while-revalidate=1800",
  };
  if (request.nextUrl.searchParams.get("download")) {
    headers["Content-Disposition"] = `attachment; filename="immersionlog-${username}-bingo.png"`;
  }
  if (!u) return FallbackCard(headers);

  const bingo = await getSeasonalBingo(u.id, u.timezone);
  if (request.nextUrl.searchParams.get("download")) {
    headers["Content-Disposition"] = `attachment; filename="immersionlog-${username}-${bingo.season.key}-bingo.png"`;
  }

  const jp = await fetchJapaneseFont(
    `${u.name} ${bingo.cells.map((c) => c.detail ?? "").join(" ")}`,
  );

  const cfg = sanitizeProfileConfig(u.profileConfig);
  const accent = getAccentPreset(cfg.accent);
  const accentHex = accent.id !== "auto" && accent.id !== "none" ? (accent.dark ?? OG_PALETTE.accent) : OG_PALETTE.accent;
  const winSet = new Set(bingo.winningCellIds);
  const rows = [0, 1, 2].map((r) => bingo.cells.slice(r * 3, r * 3 + 3));
  const host = new URL(getSiteUrl()).host;

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          background: OG_PALETTE.bg,
          color: OG_PALETTE.ink,
          padding: "46px 60px",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <OgWordmark fontSize={28} sealCell={6} sealGap={2} />
          <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end" }}>
            <div style={{ display: "flex", fontSize: 24, fontWeight: 700, color: accentHex }}>
              {bingo.season.label} Immersion Bingo
            </div>
            <div style={{ display: "flex", fontSize: 16, color: OG_PALETTE.muted, marginTop: 3 }}>
              @{u.username} · {bingo.completedCount}/9 complete
              {bingo.bingoLines > 0 ? ` · ${bingo.bingoLines} BINGO!` : ""}
            </div>
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: GAP, marginTop: 24, marginBottom: 22 }}>
          {rows.map((row, ri) => (
            <div key={ri} style={{ display: "flex", gap: GAP }}>
              {row.map((cell) => {
                const isWin = winSet.has(cell.id);
                const borderColor = isWin
                  ? "#F59E0B"
                  : cell.completed
                    ? accentHex
                    : OG_PALETTE.border;
                const bgColor = isWin
                  ? "rgba(245, 158, 11, 0.12)"
                  : cell.completed
                    ? "rgba(235, 107, 64, 0.12)"
                    : OG_PALETTE.surface;

                return (
                  <div
                    key={cell.id}
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      justifyContent: "space-between",
                      width: CELL_W,
                      height: CELL_H,
                      borderRadius: 16,
                      padding: 22,
                      background: bgColor,
                      border: `2px solid ${borderColor}`,
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                      <div style={{ display: "flex", fontSize: 13, color: OG_PALETTE.dim }}>{cell.subtitle}</div>
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          width: 28,
                          height: 28,
                          borderRadius: 999,
                          background: cell.completed ? (isWin ? "#F59E0B" : accentHex) : "rgba(255,255,255,0.06)",
                          color: cell.completed ? "#09090B" : OG_PALETTE.dim,
                          fontSize: 16,
                          fontWeight: 700,
                        }}
                      >
                        {cell.completed ? (
                          <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
                            <path
                              d="M20 6L9 17L4 12"
                              stroke="#09090B"
                              strokeWidth="3.2"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                          </svg>
                        ) : (
                          "·"
                        )}
                      </div>
                    </div>

                    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                      <div style={{ display: "flex", fontSize: 25, fontWeight: 700, lineHeight: 1.15, color: OG_PALETTE.ink }}>
                        {cell.title}
                      </div>
                      {cell.detail ? (
                        <div style={{ display: "flex", fontSize: 15, fontWeight: 600, color: isWin ? "#FBBF24" : accentHex }}>
                          {truncateText(cell.detail, 28)}
                        </div>
                      ) : (
                        <div style={{ display: "flex", fontSize: 15, color: OG_PALETTE.muted }}>{cell.progressText}</div>
                      )}
                    </div>

                    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                      <div
                        style={{
                          display: "flex",
                          width: "100%",
                          height: 6,
                          borderRadius: 999,
                          background: "rgba(255,255,255,0.08)",
                          overflow: "hidden",
                        }}
                      >
                        <div
                          style={{
                            display: "flex",
                            width: `${cell.percent}%`,
                            height: "100%",
                            background: isWin ? "#F59E0B" : accentHex,
                          }}
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          ))}
        </div>

        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: 15, color: OG_PALETTE.dim }}>
          <div style={{ display: "flex" }}>
            {bingo.season.fromKey} – {bingo.season.toKey}
          </div>
          <div style={{ display: "flex", color: OG_PALETTE.muted }}>
            {host}/u/{u.username}
          </div>
        </div>
      </div>
    ),
    {
      ...SIZE,
      headers,
      fonts: jp ? [{ name: "NotoJP", data: jp, weight: 700, style: "normal" }] : undefined,
    },
  );
}
