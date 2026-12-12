import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "immersionlog",
    short_name: "immersionlog",
    description: "Track every hour of Japanese you consume: anime, manga, visual novels, books, podcasts and more.",
    start_url: "/dashboard",
    display: "standalone",
    background_color: "#16181B",
    // Matches the app's ai-iro accent (--primary in src/app/globals.css).
    theme_color: "#2F5A8C",
    icons: [
      { src: "/icon", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/apple-icon", sizes: "180x180", type: "image/png", purpose: "any" },
    ],
  };
}
