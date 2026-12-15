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
  bg: "#13110F",
  surface: "#1A1714",
  surface2: "#231F1B",
  border: "#2A2520",
  lineStrong: "#403830",
  ink: "#EDE8DF",
  muted: "#B4ABA0",
  dim: "#8F867B",
  accent: "#EB6B40",
  accentDim: "#C84B28",
  sealEmpty: "#28231E",
  reading: "#DC6F3C",
  listening: "#24A57C",
  heatmapDark: ["#231F1B", "#47261B", "#6E3420", "#9C4628", "#CC5C34", "#F08259"] as const,
  heatmapLight: ["#EAE4D8", "#F4CFC0", "#EA9D80", "#DB6C45", "#BE4825", "#8C3016"] as const,
} as const;
