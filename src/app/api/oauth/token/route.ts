import type { NextRequest } from "next/server";
import { exchangeCode, refreshTokens } from "@/lib/oauth";
import { clientIp, json, oauthError, preflight, readParams } from "@/lib/oauth-http";
import { createRateLimiter } from "@/lib/rate-limit";

/** OAuth token endpoint: authorization_code (with PKCE) and refresh_token grants, public clients only. */

const limiter = createRateLimiter({ limit: 30, windowMs: 60_000 });

export async function POST(request: NextRequest) {
  if (!limiter(clientIp(request.headers)).allowed) return oauthError("slow_down", "Too many requests", 429);
  const p = await readParams(request);
  if (!p) return oauthError("invalid_request", "Malformed or oversized body");
  const clientId = p.client_id;
  if (!clientId) return oauthError("invalid_client", "client_id is required", 401);

  if (p.grant_type === "authorization_code") {
    if (!p.code || !p.redirect_uri || !p.code_verifier) return oauthError("invalid_request", "code, redirect_uri and code_verifier are required");
    const result = await exchangeCode({ code: p.code, clientId, redirectUri: p.redirect_uri, codeVerifier: p.code_verifier });
    return result.ok ? json(result.tokens) : oauthError(result.error, result.description);
  }
  if (p.grant_type === "refresh_token") {
    if (!p.refresh_token) return oauthError("invalid_request", "refresh_token is required");
    const result = await refreshTokens({ refreshToken: p.refresh_token, clientId });
    return result.ok ? json(result.tokens) : oauthError(result.error, result.description);
  }
  return oauthError("unsupported_grant_type", "Supported: authorization_code, refresh_token");
}

export const OPTIONS = preflight;
