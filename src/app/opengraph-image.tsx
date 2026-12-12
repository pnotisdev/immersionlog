import { ImageResponse } from "next/og";
import { OG_PALETTE } from "@/lib/brand";
import { OgWordmark } from "@/lib/og-seal";

export const alt = "immersionlog: track every hour of Japanese you consume";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const PREVIEW_WEEKS = 28;
const PREVIEW_STEPS = [0, 1, 2, 1, 3, 2, 4, 2, 0, 1, 3, 4, 5, 3, 2, 4, 3, 1, 2, 4, 5];

export default function Image() {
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
        }}
      >
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <OgWordmark fontSize={36} sealCell={8} sealGap={3} />
          <div
            style={{
              display: "flex",
              padding: "8px 16px",
              borderRadius: 8,
              background: OG_PALETTE.surface,
              border: `1px solid ${OG_PALETTE.border}`,
              fontSize: 20,
              fontWeight: 600,
              color: OG_PALETTE.accent,
            }}
          >
            Free &amp; open Japanese tracker
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", maxWidth: 980 }}>
          <div style={{ display: "flex", fontSize: 70, fontWeight: 700, lineHeight: 1.08, letterSpacing: -2.2 }}>
            Track every hour of Japanese you consume
          </div>
          <div style={{ display: "flex", marginTop: 22, fontSize: 28, color: OG_PALETTE.muted }}>
            Anime · Manga · Light novels · Visual novels · Books · YouTube · Podcasts
          </div>
        </div>

        <div
          style={{
            display: "flex",
            flexDirection: "column",
            padding: "20px 24px",
            borderRadius: 14,
            background: OG_PALETTE.surface,
            border: `1px solid ${OG_PALETTE.border}`,
            gap: 14,
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 18, color: OG_PALETTE.dim }}>
            <div style={{ display: "flex" }}>Hours, characters read, reading speed &amp; JLPT streaks</div>
            <div style={{ display: "flex", color: OG_PALETTE.accent }}>immersionlog.com</div>
          </div>
          <div style={{ display: "flex", gap: 7 }}>
            {Array.from({ length: PREVIEW_WEEKS }, (_, w) => (
              <div key={w} style={{ display: "flex", flexDirection: "column", gap: 6, flex: 1 }}>
                {Array.from({ length: 4 }, (_, r) => {
                  const idx = (w * 7 + r * 3) % PREVIEW_STEPS.length;
                  const step = PREVIEW_STEPS[idx];
                  return (
                    <div
                      key={r}
                      style={{
                        display: "flex",
                        height: 14,
                        borderRadius: 3,
                        background: OG_PALETTE.heatmapDark[step],
                      }}
                    />
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      </div>
    ),
    { ...size },
  );
}
