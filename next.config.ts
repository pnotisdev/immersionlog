import type { NextConfig } from "next";
import { REMOTE_IMAGE_PATTERNS } from "./src/lib/image-hosts";

const isDev = process.env.NODE_ENV !== "production";

/**
 * What a page may load. Scripts and styles only from this origin: inline is still
 * allowed because Next streams its RSC payload in inline <script> tags (a nonce would
 * force every page dynamic), but no third-party script can be pulled in. Images may come
 * from any https host (covers are hot-linked from many sources and arbitrary YouTube/
 * store thumbnails). connect-src allows ws:/wss: for the texthooker, which talks to a
 * WebSocket on the user's own machine (LunaTranslator, Textractor, or a custom URL),
 * and any local port for AnkiConnect, whose port is configurable.
 * Dev additionally needs eval for React Refresh.
 */
const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  "connect-src 'self' ws: wss: http://127.0.0.1:* http://localhost:*",
  "media-src 'self' blob:",
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "frame-src 'none'",
  "frame-ancestors 'none'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  // Violations are logged server-side (src/app/api/client-error).
  "report-uri /api/client-error",
].join("; ");

const nextConfig: NextConfig = {
  // Separate blue/green build directories allow building the next release without touching live chunks.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  // Don't advertise the framework in responses.
  poweredByHeader: false,
  // PGlite ships WASM and postgres.js opens sockets — keep both out of the server bundle.
  serverExternalPackages: ["@electric-sql/pglite", "postgres"],
  experimental: {
    serverActions: {
      // Next's default is 1MB, which silently capped avatar uploads (advertised as 2MB,
      // src/lib/avatar.ts) and would reject most banner photos (4MB, src/lib/banner.ts).
      // Both actions still enforce their own, smaller caps before decoding anything;
      // this leaves headroom over the larger of them for multipart overhead.
      bodySizeLimit: "12mb",
    },
  },
  async redirects() {
    // The old "fully voiced" shelf is now one filter of the visual novel explorer.
    return [{ source: "/discover/voiced_vn", destination: "/discover/visual_novel?voiced=full", permanent: true }];
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          // Safe to set unconditionally: nginx only ever terminates this app over HTTPS
          // (see the port-3001 firewall rule this pairs with — that path never reaches here).
          { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          // No legitimate reason for this app to be framed by another origin.
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          // Report-only for now: browsers report what this policy would block, without
          // blocking it. Browser extensions inject scripts and frames that a strict
          // policy can trip over, and a blocked one can break the page for that visitor;
          // switch to enforcing once the reports show nothing legitimate is caught.
          { key: "Content-Security-Policy-Report-Only", value: CONTENT_SECURITY_POLICY },
          // Nothing here uses these; deny them so an injected script couldn't either.
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()" },
          { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
        ],
      },
    ];
  },
  images: {
    // Cache proxied covers for 7 days and avoid generating unused 4K (2048/3840) sizes.
    minimumCacheTTL: 604800,
    deviceSizes: [640, 750, 828, 1080, 1200, 1920],
    // Restricted to the CDNs this app actually pulls media from (see src/lib/sources/*)
    // plus DiceBear (generated avatars, see scripts/seed-demo.ts). A wildcard hostname here
    // would let anyone proxy arbitrary third-party images through /_next/image.
    remotePatterns: [...REMOTE_IMAGE_PATTERNS],
  },
};

export default nextConfig;
