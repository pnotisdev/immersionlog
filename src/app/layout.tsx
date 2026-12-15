import type { Metadata } from "next";
import { IBM_Plex_Mono, IBM_Plex_Sans, Newsreader, Noto_Sans_JP } from "next/font/google";
import Script from "next/script";
import { ThemeProvider } from "next-themes";
import { getSiteUrl } from "@/lib/site";
import { Toaster } from "@/components/ui/sonner";
import "./globals.css";

// Plex reads calmly at body sizes and sits well beside Japanese text. Three weights:
// 400 for text, 500 for controls, 600 for headings and numbers.
const plexSans = IBM_Plex_Sans({ variable: "--font-sans", subsets: ["latin"], weight: ["400", "500", "600"] });
const plexMono = IBM_Plex_Mono({ variable: "--font-geist-mono", subsets: ["latin"], weight: ["400", "500", "600"] });
const newsreader = Newsreader({
  variable: "--font-editorial",
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  style: ["normal", "italic"],
});
// Japanese titles must render in a designed JP face, not the Latin font's fallback
// (redesign.md §2.2, defect #14) — applied via [lang="ja"] in globals.css.
const notoSansJP = Noto_Sans_JP({ variable: "--font-jp", weight: ["400", "500", "600", "700"], preload: false });

export const metadata: Metadata = {
  // Without this, Next resolves relative OG/Twitter image URLs (every opengraph-image.tsx
  // in this app returns one implicitly) against "http://localhost:3000" at build time —
  // fine in dev, silently wrong in production. See src/lib/site.ts.
  metadataBase: new URL(getSiteUrl()),
  title: { default: "immersionlog", template: "%s · immersionlog" },
  description: "Track everything you consume in Japanese: anime, manga, VNs, books, movies, podcasts, and your hours.",
  applicationName: "immersionlog",
  openGraph: { siteName: "immersionlog", type: "website", locale: "en_US" },
  twitter: { card: "summary_large_image" },
  // Search Console / Bing Webmaster ownership, set per deployment.
  verification: {
    google: process.env.GOOGLE_SITE_VERIFICATION || undefined,
    other: process.env.BING_SITE_VERIFICATION ? { "msvalidate.01": process.env.BING_SITE_VERIFICATION } : undefined,
  },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  const umamiWebsiteId = process.env.NEXT_PUBLIC_UMAMI_WEBSITE_ID;
  return (
    <html lang="en" suppressHydrationWarning className={`${plexSans.variable} ${plexMono.variable} ${newsreader.variable} ${notoSansJP.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col">
        <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
          {children}
          <Toaster richColors position="bottom-right" />
        </ThemeProvider>
        {umamiWebsiteId ? (
          <Script src="/umami/script.js" data-website-id={umamiWebsiteId} strategy="afterInteractive" />
        ) : null}
      </body>
    </html>
  );
}
