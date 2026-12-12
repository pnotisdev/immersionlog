import "server-only";
import { NextResponse } from "next/server";

/**
 * Response helpers for the OAuth and MCP endpoints. CORS is open (`*`) on purpose:
 * these endpoints take no cookies, only bearer tokens or PKCE-bound codes a browser
 * never attaches by itself, so letting any origin call them (browser-based MCP clients
 * do) gives a page nothing it couldn't do by itself.
 */
export const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type, Mcp-Protocol-Version, Mcp-Session-Id, Last-Event-ID",
  "Access-Control-Expose-Headers": "WWW-Authenticate, Mcp-Session-Id",
  "Access-Control-Max-Age": "86400",
};

const BASE_HEADERS = { ...CORS_HEADERS, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };

export function json(data: unknown, status = 200, headers: Record<string, string> = {}) {
  return NextResponse.json(data, { status, headers: { ...BASE_HEADERS, ...headers } });
}

export function oauthError(error: string, description: string, status = 400) {
  return json({ error, error_description: description }, status);
}

export function preflight() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

/** The client IP nginx saw. The last x-forwarded-for hop is the one nginx added; earlier ones are caller-supplied. */
export function clientIp(h: Headers): string {
  return h.get("x-forwarded-for")?.split(",").pop()?.trim() || "unknown";
}

/** Reads an OAuth request body: form-encoded per the spec, JSON accepted too. Null if too large or malformed. */
export async function readParams(request: Request, maxBytes = 8_000): Promise<Record<string, string> | null> {
  const text = await request.text();
  if (text.length > maxBytes) return null;
  const type = request.headers.get("content-type") ?? "";
  if (type.includes("application/json")) {
    try {
      const body = JSON.parse(text || "{}");
      if (!body || typeof body !== "object" || Array.isArray(body)) return null;
      return Object.fromEntries(Object.entries(body).filter(([, v]) => typeof v === "string")) as Record<string, string>;
    } catch {
      return null;
    }
  }
  return Object.fromEntries(new URLSearchParams(text));
}
