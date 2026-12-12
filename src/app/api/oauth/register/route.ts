import type { NextRequest } from "next/server";
import { z } from "zod";
import { isAllowedRedirectUri, registerClient } from "@/lib/oauth";
import { clientIp, json, oauthError, preflight } from "@/lib/oauth-http";
import { createRateLimiter } from "@/lib/rate-limit";

/**
 * RFC 7591 dynamic client registration. Open, as MCP clients expect, but it can only
 * produce public clients whose redirect URIs are on the allowlist (src/lib/oauth.ts),
 * so registering a client gives nobody a way to receive another user's codes.
 */

const limiter = createRateLimiter({ limit: 20, windowMs: 60 * 60_000 });

const schema = z.object({
  client_name: z.string().trim().min(1).max(80).optional(),
  redirect_uris: z.array(z.string()).min(1).max(10),
  grant_types: z.array(z.string()).optional(),
  response_types: z.array(z.string()).optional(),
  token_endpoint_auth_method: z.string().optional(),
});

export async function POST(request: NextRequest) {
  if (!limiter(clientIp(request.headers)).allowed) return oauthError("slow_down", "Too many registrations", 429);
  const text = await request.text();
  if (text.length > 8_000) return oauthError("invalid_client_metadata", "Request too large", 413);
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return oauthError("invalid_client_metadata", "Body must be JSON");
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return oauthError("invalid_client_metadata", parsed.error.issues[0]?.message ?? "Invalid metadata");
  const meta = parsed.data;

  const bad = meta.redirect_uris.find((u) => !isAllowedRedirectUri(u));
  if (bad) return oauthError("invalid_redirect_uri", `Redirect URI not allowed: ${bad.slice(0, 200)}`);
  if (meta.grant_types?.some((g) => g !== "authorization_code" && g !== "refresh_token")) {
    return oauthError("invalid_client_metadata", "Only authorization_code and refresh_token grants are supported");
  }
  if (meta.response_types?.some((r) => r !== "code")) return oauthError("invalid_client_metadata", "Only the code response type is supported");

  // Control characters would make the name render oddly on the consent screen.
  const name = (meta.client_name ?? "MCP client").replace(/[\p{Cc}\p{Cf}]/gu, "").trim() || "MCP client";
  const client = await registerClient(name, [...new Set(meta.redirect_uris)]);
  return json(
    {
      client_id: client.id,
      client_id_issued_at: Math.floor(client.createdAt.getTime() / 1000),
      client_name: client.name,
      redirect_uris: client.redirectUris,
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    },
    201,
  );
}

export const OPTIONS = preflight;
