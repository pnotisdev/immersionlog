import { ImageResponse } from "next/og";
import { OG_PALETTE } from "@/lib/brand";
import { formatDuration, formatNumber } from "@/lib/format";
import { getOgFonts } from "@/lib/og-fonts";
import { OgWordmark } from "@/lib/og-seal";
import { getAccentPreset, sanitizeProfileConfig } from "@/lib/profile-config";
import { levelFromSeconds } from "@/lib/progression";
import { getProgression } from "@/lib/progression-queries";
import { getPublicUser } from "@/lib/ranking-queries";

export const alt = "immersionlog profile";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

/** Cuts a bio to one clean line for the OG card rather than truncating mid-word. */
function truncateBio(bio: string, max: number): string {
  if (bio.length <= max) return bio;
  const cut = bio.slice(0, max);
  const lastSpace = cut.lastIndexOf(" ");
  return `${cut.slice(0, lastSpace > 0 ? lastSpace : max)}…`;
}

export default async function Image({ params }: { params: Promise<{ username: string }> }) {
  const { username } = await params;
  const user = await getPublicUser(username);

  if (!user) {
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
            fontFamily: "IBM Plex Sans",
            gap: 24,
          }}
        >
          <OgWordmark fontSize={68} sealCell={14} sealGap={4} />
          <div style={{ display: "flex", fontSize: 28, color: OG_PALETTE.muted }}>
            Track every hour of Japanese you consume
          </div>
        </div>
      ),
      { ...size, fonts: getOgFonts() },
    );
  }

  const prog = await getProgression(user.id, user.timezone, new Date(), user.streakGraceEnabled);
  const total = prog.totals.total;
  const level = levelFromSeconds(total).level;
  const readingPct = total > 0 ? Math.round((prog.totals.reading / total) * 100) : 0;
  const listeningPct = total > 0 ? Math.round((prog.totals.listening / total) * 100) : 0;
  const cfg = sanitizeProfileConfig(user.profileConfig);
  const accentColor = getAccentPreset(cfg.accent).dark ?? OG_PALETTE.accent;
  const bioLine = user.bio ?? cfg.tagline;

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
          padding: "52px 68px",
          color: OG_PALETTE.ink,
          fontFamily: "IBM Plex Sans",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <OgWordmark fontSize={30} sealCell={7} sealGap={2} />
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            {cfg.jlptLevel && (
              <div
                style={{
                  display: "flex",
                  padding: "8px 16px",
                  borderRadius: 8,
                  background: OG_PALETTE.surface,
                  border: `1px solid ${OG_PALETTE.border}`,
                  fontSize: 22,
                  fontWeight: 600,
                  color: OG_PALETTE.ink,
                }}
              >
                {cfg.jlptLevel === "Native" ? "Native" : `JLPT ${cfg.jlptLevel}`}
              </div>
            )}
            <div
              style={{
                display: "flex",
                padding: "8px 16px",
                borderRadius: 8,
                background: OG_PALETTE.surface,
                border: `1px solid ${OG_PALETTE.border}`,
                fontSize: 22,
                fontWeight: 600,
                color: accentColor,
              }}
            >
              Lv. {level}
            </div>
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", maxWidth: 960 }}>
          <div style={{ display: "flex", fontSize: 72, fontWeight: 700, letterSpacing: -2, lineHeight: 1.08 }}>
            {user.name.length > 28 ? `${user.name.slice(0, 27)}…` : user.name}
          </div>
          <div style={{ display: "flex", marginTop: 12, fontSize: 30, fontWeight: 500, color: accentColor }}>
            @{user.username}
          </div>
          <div style={{ display: "flex", marginTop: 22, fontSize: 26, color: OG_PALETTE.muted }}>
            {bioLine ? truncateBio(bioLine, 96) : "Tracking Japanese immersion on immersionlog"}
          </div>
        </div>

        <div
          style={{
            display: "flex",
            flexDirection: "column",
            padding: "24px 30px",
            borderRadius: 14,
            background: OG_PALETTE.surface,
            border: `1px solid ${OG_PALETTE.border}`,
            gap: 18,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <div style={{ display: "flex", gap: 48 }}>
              <StatBlock label="Time immersed" value={formatDuration(total)} />
              <StatBlock label="Current streak" value={`${prog.currentStreak} ${prog.currentStreak === 1 ? "day" : "days"}`} />
              <StatBlock label="Active days" value={formatNumber(prog.activeDays)} />
            </div>
            {total > 0 && (
              <div style={{ display: "flex", fontSize: 20, color: OG_PALETTE.muted, gap: 18 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <div style={{ display: "flex", width: 10, height: 10, borderRadius: 5, background: OG_PALETTE.reading }} />
                  Reading {readingPct}%
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <div style={{ display: "flex", width: 10, height: 10, borderRadius: 5, background: OG_PALETTE.listening }} />
                  Listening {listeningPct}%
                </div>
              </div>
            )}
          </div>
          {total > 0 && (
            <div style={{ display: "flex", height: 8, borderRadius: 4, overflow: "hidden", background: OG_PALETTE.surface2 }}>
              {readingPct > 0 && <div style={{ display: "flex", width: `${readingPct}%`, background: OG_PALETTE.reading }} />}
              {listeningPct > 0 && <div style={{ display: "flex", width: `${listeningPct}%`, background: OG_PALETTE.listening }} />}
            </div>
          )}
        </div>
      </div>
    ),
    { ...size, fonts: getOgFonts() },
  );
}

function StatBlock({ label, value }: { label: string; value: string }) {
  return (
    <div style={{ display: "flex", flexDirection: "column" }}>
      <div style={{ display: "flex", fontSize: 18, color: OG_PALETTE.dim }}>{label}</div>
      <div style={{ display: "flex", marginTop: 4, fontSize: 34, fontWeight: 700, color: OG_PALETTE.ink }}>{value}</div>
    </div>
  );
}
