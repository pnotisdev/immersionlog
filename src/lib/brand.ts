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
  bg: "#16181B",
  surface: "#1C1F23",
  surface2: "#23272C",
  border: "#2B2F35",
  lineStrong: "#3A3F46",
  ink: "#E2E1DD",
  muted: "#A2A5A9",
  dim: "#7C8085",
  accent: "#93B4DC",
  accentDim: "#2F5A8C",
  sealEmpty: "#252A30",
  reading: "#DC6F3C",
  listening: "#24A57C",
  heatmapDark: ["#23272C", "#263A52", "#335379", "#4A73A2", "#7198C6", "#A9C4E4"] as const,
  heatmapLight: ["#EEEFEF", "#D3DFEC", "#A7BFDA", "#6F94C0", "#4A74A5", "#315782"] as const,
} as const;
