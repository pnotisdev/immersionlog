import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { revokeToken } from "@/lib/oauth";
import { CORS_HEADERS, clientIp, oauthError, preflight, readParams } from "@/lib/oauth-http";
import { createRateLimiter } from "@/lib/rate-limit";

/** RFC 7009 token revocation. Revoking either token ends the whole connection. Always 200, per the spec. */

const limiter = createRateLimiter({ limit: 30, windowMs: 60_000 });

export async function POST(request: NextRequest) {
  if (!limiter(clientIp(request.headers)).allowed) return oauthError("slow_down", "Too many requests", 429);
  const p = await readParams(request);
  if (!p) return oauthError("invalid_request", "Malformed or oversized body");
  if (p.token) await revokeToken(p.token, p.client_id ?? null);
  return new NextResponse(null, { status: 200, headers: { ...CORS_HEADERS, "Cache-Control": "no-store" } });
}

export const OPTIONS = preflight;
