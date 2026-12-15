/**
 * Shared brand constants for the 5×5 ascending diagonal vermillion hanko seal
 * and Satori/SVG cards (mirrors src/app/globals.css tokens where CSS variables aren't available).
 */
export const BRAND_SEAL_RAMP = ["#893A24", "#AE4529", "#D85531", "#E57A5D", "#EBAA98"] as const;

export const BRAND_SEAL_GRID = [
  [1, 0, 0, 0, 0],
  [2, 1, 0, 0, 0],
  [3, 2, 1, 0, 0],
  [4, 3, 2, 1, 0],
  [5, 4, 3, 2, 1],
] as const;

export const OG_PALETTE = {
  bg: "#111214",
  surface: "#17191C",
  surface2: "#202327",
  border: "#282B30",
  lineStrong: "#3B4049",
  ink: "#ECEEF0",
  muted: "#9EA4AE",
  dim: "#7C828D",
  accent: "#E55335",
  accentDim: "#CF3F24",
  sealEmpty: "#24272C",
  reading: "#DC6F3C",
  listening: "#24A57C",
  heatmapDark: ["#202327", "#482019", "#732D21", "#A43B27", "#D24C30", "#F07054"] as const,
  heatmapLight: ["#EBEDF0", "#F8CFC6", "#F09A88", "#E2644A", "#C83F24", "#942914"] as const,
} as const;
