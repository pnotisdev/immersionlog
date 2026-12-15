import { ImageResponse } from "next/og";
import { OG_PALETTE } from "@/lib/brand";
import { getClubInviteByCode } from "@/lib/club-queries";
import { getOgFonts } from "@/lib/og-fonts";
import { OgWordmark } from "@/lib/og-seal";

export const alt = "Club invite on immersionlog";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

function truncate(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`;
}

export default async function Image({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const club = await getClubInviteByCode(code);

  if (!club) {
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
            Join a Japanese immersion club
          </div>
        </div>
      ),
      { ...size, fonts: getOgFonts() },
    );
  }

  const currentPick = club.picks.find((p) => p.status === "current");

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
          padding: "56px 68px",
          color: OG_PALETTE.ink,
          fontFamily: "IBM Plex Sans",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <OgWordmark fontSize={32} sealCell={7} sealGap={2} />
          <div
            style={{
              display: "flex",
              padding: "8px 16px",
              borderRadius: 8,
              background: OG_PALETTE.surface,
              border: `1px solid ${OG_PALETTE.border}`,
              fontSize: 22,
              fontWeight: 600,
              color: OG_PALETTE.accent,
            }}
          >
            Club invite
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", maxWidth: 960 }}>
          <div style={{ display: "flex", fontSize: 68, fontWeight: 700, letterSpacing: -2, lineHeight: 1.08 }}>
            {truncate(club.name, 42)}
          </div>
          <div style={{ display: "flex", marginTop: 18, fontSize: 28, color: OG_PALETTE.muted, lineHeight: 1.4 }}>
            {club.description
              ? truncate(club.description, 120)
              : `Immerse together with ${club.members} ${club.members === 1 ? "learner" : "learners"} on immersionlog.`}
          </div>
        </div>

        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: "22px 28px",
            borderRadius: 14,
            background: OG_PALETTE.surface,
            border: `1px solid ${OG_PALETTE.border}`,
            fontSize: 24,
          }}
        >
          <div style={{ display: "flex", gap: 36, color: OG_PALETTE.ink, fontWeight: 600 }}>
            <div style={{ display: "flex" }}>
              {club.members} {club.members === 1 ? "member" : "members"}
            </div>
            {currentPick && (
              <div style={{ display: "flex", color: OG_PALETTE.accent }}>
                Current pick: {truncate(currentPick.title, 36)}
              </div>
            )}
          </div>
          <div style={{ display: "flex", fontSize: 20, color: OG_PALETTE.dim }}>immersionlog.com</div>
        </div>
      </div>
    ),
    { ...size, fonts: getOgFonts() },
  );
}
