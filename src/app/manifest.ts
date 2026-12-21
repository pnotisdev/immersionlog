import type { MetadataRoute } from "next";
import { OG_PALETTE } from "@/lib/brand";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "immersionlog",
    short_name: "immersionlog",
    description: "Track every hour of Japanese you consume: anime, manga, visual novels, books, podcasts and more.",
    start_url: "/dashboard",
    display: "standalone",
    background_color: OG_PALETTE.bg,
    // The accent, as in the viewport's themeColor (src/app/layout.tsx).
    theme_color: OG_PALETTE.accent,
    icons: [
      { src: "/icon", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/apple-icon", sizes: "180x180", type: "image/png", purpose: "any" },
    ],
  };
}
