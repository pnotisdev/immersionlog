import { BRAND_SEAL_GRID, BRAND_SEAL_RAMP, OG_PALETTE } from "./brand";

/** Satori-safe 5×5 ascending diagonal vermillion hanko seal + immersionlog lockup. */
export function OgSeal({ cell = 8, gap = 3, radius = 2 }: { cell?: number; gap?: number; radius?: number }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap }}>
      {BRAND_SEAL_GRID.map((row, r) => (
        <div key={r} style={{ display: "flex", gap }}>
          {row.map((step, c) => (
            <div
              key={c}
              style={{
                display: "flex",
                width: cell,
                height: cell,
                borderRadius: radius,
                background: step === 0 ? OG_PALETTE.sealEmpty : BRAND_SEAL_RAMP[step - 1],
              }}
            />
          ))}
        </div>
      ))}
    </div>
  );
}

export function OgWordmark({
  fontSize = 30,
  sealCell = 7,
  sealGap = 2,
}: {
  fontSize?: number;
  sealCell?: number;
  sealGap?: number;
}) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
      <OgSeal cell={sealCell} gap={sealGap} radius={Math.max(1, Math.round(sealCell / 5))} />
      <div style={{ display: "flex", fontFamily: "IBM Plex Sans", fontSize, fontWeight: 600, color: OG_PALETTE.ink, letterSpacing: -0.8 }}>
        immersion<span style={{ color: OG_PALETTE.dim }}>log</span>
      </div>
    </div>
  );
}
