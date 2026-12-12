import { ImageResponse } from "next/og";
import { BRAND_SEAL_GRID, BRAND_SEAL_RAMP, OG_PALETTE } from "@/lib/brand";

export const size = { width: 512, height: 512 };
export const contentType = "image/png";

export default function Icon() {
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
          padding: 36,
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
            borderRadius: 96,
          }}
        >
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            {BRAND_SEAL_GRID.map((row, r) => (
              <div key={r} style={{ display: "flex", gap: 14 }}>
                {row.map((step, c) => (
                  <div
                    key={c}
                    style={{
                      display: "flex",
                      width: 56,
                      height: 56,
                      borderRadius: 11,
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
