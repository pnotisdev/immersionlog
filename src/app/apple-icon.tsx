import { ImageResponse } from "next/og";
import { BRAND_SEAL_GRID, BRAND_SEAL_RAMP, OG_PALETTE } from "@/lib/brand";

export const size = { width: 180, height: 180 };
export const contentType = "image/png";

export default function AppleIcon() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: OG_PALETTE.bg,
          padding: 14,
        }}
      >
        <div
          style={{
            width: "100%",
            height: "100%",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            background: OG_PALETTE.surface,
            border: `2px solid ${OG_PALETTE.border}`,
            borderRadius: 34,
          }}
        >
          <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
            {BRAND_SEAL_GRID.map((row, r) => (
              <div key={r} style={{ display: "flex", gap: 5 }}>
                {row.map((step, c) => (
                  <div
                    key={c}
                    style={{
                      display: "flex",
                      width: 20,
                      height: 20,
                      borderRadius: 4,
                      background: step === 0 ? OG_PALETTE.sealEmpty : BRAND_SEAL_RAMP[step - 1],
                    }}
                  />
                ))}
              </div>
            ))}
          </div>
        </div>
      </div>
    ),
    { ...size },
  );
}
