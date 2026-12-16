import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import type { NextRequest } from "next/server";
import { buildMcpServer } from "@/lib/mcp-tools";
import { DEFAULT_SCOPE, protectedResourceMetadataUrl, verifyAccessToken } from "@/lib/oauth";
import { CORS_HEADERS, clientIp, json, preflight } from "@/lib/oauth-http";
import { createRateLimiter } from "@/lib/rate-limit";

/**
 * The MCP server (Streamable HTTP, stateless, JSON responses). Authenticated only by an
 * OAuth access token from src/lib/oauth.ts in `Authorization: Bearer`. Cookies are
 * ignored entirely, so a signed-in browser can't be tricked into calling it. A request
 * without a valid token gets a 401 pointing at the protected resource metadata, which
 * is how MCP clients discover where to sign the user in.
 */

const limiter = createRateLimiter({ limit: 120, windowMs: 60_000 });
// Bad tokens per IP: each costs a database lookup. Generous, because Claude calls from
// shared egress IPs on behalf of every user, and expired tokens are routine there.
const failedAuthLimiter = createRateLimiter({ limit: 300, windowMs: 60_000 });
const MAX_BODY = 64_000;

function unauthorized(error: "invalid_token" | "insufficient_scope", description: string, status = 401) {
  // Clients ask for exactly the scopes named here, so name all of them: the consent screen lists what each allows.
  const challenge = `Bearer resource_metadata="${protectedResourceMetadataUrl()}", error="${error}", error_description="${description}", scope="${DEFAULT_SCOPE}"`;
  return json({ error, error_description: description }, status, { "WWW-Authenticate": challenge });
}

async function handle(request: NextRequest) {
  const auth = request.headers.get("authorization");
  const token = auth?.startsWith("Bearer ") ? auth.slice(7).trim() : null;
  const principal = token ? await verifyAccessToken(token) : null;
  if (!principal && token && !failedAuthLimiter(clientIp(request.headers)).allowed) return json({ error: "rate_limited" }, 429, { "Retry-After": "60" });
  if (!principal) return unauthorized("invalid_token", token ? "The access token is invalid or expired" : "Sign in to connect immersionlog");
  if (!principal.scopes.includes("read")) return unauthorized("insufficient_scope", "This connection lacks the read scope", 403);
  if (!limiter(principal.user.id).allowed) return json({ error: "rate_limited" }, 429, { "Retry-After": "30" });

  // Stateless: no sessions, no server-sent event stream. Each POST is self-contained.
  if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405, { Allow: "POST" });
  const text = await request.text();
  if (text.length > MAX_BODY) return json({ error: "request_too_large" }, 413);
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }, 400);
  }

  const server = buildMcpServer(principal);
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await server.connect(transport);
  try {
    const response = await transport.handleRequest(request, {
      parsedBody: body,
      authInfo: { token: token!, clientId: principal.clientId, scopes: principal.scopes },
    });
    const headers = new Headers(response.headers);
    for (const [k, v] of Object.entries(CORS_HEADERS)) headers.set(k, v);
    headers.set("Cache-Control", "no-store");
    return new Response(response.body, { status: response.status, headers });
  } finally {
    // JSON mode resolves only after the reply is built, so closing here is safe.
    void server.close();
  }
}

export const POST = handle;
export const GET = handle;
export const DELETE = handle;
export const OPTIONS = preflight;
