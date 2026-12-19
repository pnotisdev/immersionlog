import "server-only";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { and, desc, eq, gt, lt, sql } from "drizzle-orm";
import { db } from "@/db";
import { oauthClients, oauthCodes, oauthGrants, user as userTable } from "@/db/schema";
import { getSiteUrl } from "@/lib/site";

/**
 * A small OAuth 2.1 authorization server, just enough for MCP clients (Claude) to connect
 * to /api/mcp on a user's behalf. Supports exactly the shapes the MCP spec needs:
 *
 * - Dynamic client registration (RFC 7591), public clients only, no client secrets.
 * - Authorization code grant with mandatory PKCE (S256), and refresh token rotation.
 * - Redirect URIs from an allowlist: Claude's hosted callback, plus loopback addresses
 *   for local clients (Claude Desktop, Claude Code). Open registration with arbitrary
 *   redirect URIs would let anyone register a client named "Claude" that sends codes to
 *   their own server, and phish users with a real-looking consent screen.
 * - Four scopes: `read`; `write` (timers and logging time); `lists` (the user's own lists,
 *   private ones included, and planning titles); `vocabulary` (the Known and Studying
 *   word lists, read and edited). A connection keeps the scopes it was
 *   approved with: what a scope allows never grows, a new ability gets a new scope.
 *
 * Tokens are random, prefixed (`ilo_` access, `ilr_` refresh) and stored only as SHA-256
 * hashes. They're accepted only as `Authorization: Bearer` on /api/mcp. They're never
 * a site session, so they can't open pages, call server actions or reach /api/ext.
 */

export const SCOPES = ["read", "write", "lists", "vocabulary"] as const;
export const DEFAULT_SCOPE = "read write lists vocabulary";

const CODE_TTL_MS = 5 * 60_000;
export const ACCESS_TTL_S = 60 * 60;
const REFRESH_TTL_MS = 30 * 86_400_000;
const TOUCH_EVERY_MS = 5 * 60_000;

const ACCESS_PREFIX = "ilo_";
const REFRESH_PREFIX = "ilr_";
const TOKEN_RE = /^il[or]_[A-Za-z0-9_-]{43}$/;

/** Claude's hosted OAuth callbacks. Extend with MCP_EXTRA_REDIRECT_URIS (comma-separated, exact match). */
const HOSTED_REDIRECTS = ["https://claude.ai/api/mcp/auth_callback", "https://claude.com/api/mcp/auth_callback"];
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

export function issuer(): string {
  return getSiteUrl();
}

/** The protected resource's canonical URL (RFC 8707 / RFC 9728). */
export function mcpResource(): string {
  return `${issuer()}/api/mcp`;
}

export function protectedResourceMetadataUrl(): string {
  return `${issuer()}/.well-known/oauth-protected-resource/api/mcp`;
}

function hash(secret: string): string {
  return createHash("sha256").update(secret).digest("hex");
}

function newSecret(prefix = ""): string {
  return prefix + randomBytes(32).toString("base64url");
}

function extraRedirects(): string[] {
  return (process.env.MCP_EXTRA_REDIRECT_URIS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * True if a client may register this redirect URI. Loopback URIs are always safe to
 * allow: a code sent there only ever reaches a program on the user's own machine.
 */
export function isAllowedRedirectUri(raw: string): boolean {
  if (raw.length > 500) return false;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (url.hash || url.username || url.password) return false;
  if (url.protocol === "http:" && LOOPBACK_HOSTS.has(url.hostname)) return true;
  return [...HOSTED_REDIRECTS, ...extraRedirects()].includes(raw);
}

/** Accepts a missing resource, or one naming this server's MCP endpoint (with or without a trailing slash). */
export function isOurResource(resource: string | null | undefined): boolean {
  if (!resource) return true;
  const base = mcpResource();
  return resource === base || resource === `${base}/` || resource === issuer() || resource === `${issuer()}/`;
}

/** Parses a requested scope string. Null if it asks for anything we don't offer. */
export function parseScope(raw: string | null | undefined): string | null {
  const parts = (raw ?? "").split(" ").filter(Boolean);
  if (parts.length === 0) return DEFAULT_SCOPE;
  if (!parts.every((p) => (SCOPES as readonly string[]).includes(p))) return null;
  return [...new Set(parts)].join(" ");
}

// --- Clients ---

/** Clients that never got a connection are dropped after this long (registration is open, so they'd pile up). */
const UNUSED_CLIENT_TTL_MS = 7 * 86_400_000;

export async function registerClient(name: string, redirectUris: string[]) {
  await db
    .delete(oauthClients)
    .where(
      and(
        lt(oauthClients.createdAt, new Date(Date.now() - UNUSED_CLIENT_TTL_MS)),
        sql`not exists (select 1 from ${oauthGrants} where ${oauthGrants.clientId} = ${oauthClients.id})`,
        sql`not exists (select 1 from ${oauthCodes} where ${oauthCodes.clientId} = ${oauthClients.id})`,
      ),
    );
  const [row] = await db
    .insert(oauthClients)
    .values({ id: "ilc_" + randomBytes(16).toString("base64url"), name, redirectUris })
    .returning();
  return row;
}

export async function getClient(id: string) {
  if (id.length > 64) return undefined;
  return db.query.oauthClients.findFirst({ where: eq(oauthClients.id, id) });
}

// --- Authorization codes ---

export async function createAuthorizationCode(input: {
  clientId: string;
  userId: string;
  redirectUri: string;
  codeChallenge: string;
  scope: string;
}): Promise<string> {
  const code = newSecret();
  const now = new Date();
  // Opportunistic cleanup: codes are short-lived, so this table never grows much.
  await db.delete(oauthCodes).where(lt(oauthCodes.expiresAt, now));
  await db.insert(oauthCodes).values({ ...input, codeHash: hash(code), expiresAt: new Date(now.getTime() + CODE_TTL_MS) });
  return code;
}

export interface TokenSet {
  access_token: string;
  token_type: "Bearer";
  expires_in: number;
  refresh_token: string;
  scope: string;
}

export type TokenResult = { ok: true; tokens: TokenSet } | { ok: false; error: "invalid_grant" | "invalid_client"; description: string };

function pkceMatches(verifier: string, challenge: string): boolean {
  if (!/^[A-Za-z0-9._~-]{43,128}$/.test(verifier)) return false;
  const computed = Buffer.from(createHash("sha256").update(verifier).digest("base64url"));
  const expected = Buffer.from(challenge);
  return computed.length === expected.length && timingSafeEqual(computed, expected);
}

async function userIsActive(userId: string): Promise<boolean> {
  const u = await db.query.user.findFirst({ where: eq(userTable.id, userId), columns: { banned: true, banExpires: true } });
  if (!u) return false;
  return !(u.banned && (!u.banExpires || u.banExpires > new Date()));
}

function freshTokens(scope: string) {
  const now = Date.now();
  const access = newSecret(ACCESS_PREFIX);
  const refresh = newSecret(REFRESH_PREFIX);
  return {
    tokens: { access_token: access, token_type: "Bearer" as const, expires_in: ACCESS_TTL_S, refresh_token: refresh, scope },
    columns: {
      accessHash: hash(access),
      accessExpiresAt: new Date(now + ACCESS_TTL_S * 1000),
      refreshHash: hash(refresh),
      refreshExpiresAt: new Date(now + REFRESH_TTL_MS),
    },
  };
}

/** Redeems an authorization code. Single-use: the code is deleted before anything is checked. */
export async function exchangeCode(input: { code: string; clientId: string; redirectUri: string; codeVerifier: string }): Promise<TokenResult> {
  const [row] = await db.delete(oauthCodes).where(eq(oauthCodes.codeHash, hash(input.code))).returning();
  const bad = (description: string): TokenResult => ({ ok: false, error: "invalid_grant", description });
  if (!row || row.expiresAt < new Date()) return bad("Code is invalid or expired");
  if (row.clientId !== input.clientId) return bad("Code was issued to another client");
  if (row.redirectUri !== input.redirectUri) return bad("redirect_uri doesn't match");
  if (!pkceMatches(input.codeVerifier, row.codeChallenge)) return bad("PKCE verification failed");
  if (!(await userIsActive(row.userId))) return bad("Account unavailable");

  const { tokens, columns } = freshTokens(row.scope);
  // Opportunistic cleanup of connections whose refresh token ran out.
  await db.delete(oauthGrants).where(lt(oauthGrants.refreshExpiresAt, new Date()));
  await db.insert(oauthGrants).values({ id: randomBytes(16).toString("base64url"), userId: row.userId, clientId: row.clientId, scope: row.scope, ...columns });
  return { ok: true, tokens };
}

/** Rotates a grant's tokens. The UPDATE matches on the old refresh hash, so two racing refreshes can't both win. */
export async function refreshTokens(input: { refreshToken: string; clientId: string }): Promise<TokenResult> {
  if (!TOKEN_RE.test(input.refreshToken) || !input.refreshToken.startsWith(REFRESH_PREFIX)) {
    return { ok: false, error: "invalid_grant", description: "Refresh token is invalid" };
  }
  const current = await db.query.oauthGrants.findFirst({
    where: and(eq(oauthGrants.refreshHash, hash(input.refreshToken)), gt(oauthGrants.refreshExpiresAt, new Date())),
  });
  if (!current || current.clientId !== input.clientId || !(await userIsActive(current.userId))) {
    return { ok: false, error: "invalid_grant", description: "Refresh token is invalid or expired" };
  }
  const { tokens, columns } = freshTokens(current.scope);
  const [updated] = await db
    .update(oauthGrants)
    .set({ ...columns, lastUsedAt: new Date() })
    .where(and(eq(oauthGrants.id, current.id), eq(oauthGrants.refreshHash, current.refreshHash)))
    .returning({ id: oauthGrants.id });
  if (!updated) return { ok: false, error: "invalid_grant", description: "Refresh token was already used" };
  return { ok: true, tokens };
}

// --- Access tokens ---

export interface McpPrincipal {
  grantId: string;
  clientId: string;
  scopes: string[];
  user: {
    id: string;
    name: string;
    username: string | null;
    timezone: string;
    /** 18+ setting and muted tags: recommendations follow them like Discover does. */
    nsfwMode?: string | null;
    showAdultCovers?: boolean | null;
    mutedTags?: string[];
    /** Streaks bridge one rest day a week, as on the site. */
    streakGraceEnabled?: boolean | null;
  };
}

/** The user behind an access token, or null if it's unknown, expired, revoked or the user is banned. */
export async function verifyAccessToken(token: string): Promise<McpPrincipal | null> {
  if (!TOKEN_RE.test(token) || !token.startsWith(ACCESS_PREFIX)) return null;
  const now = new Date();
  const [row] = await db
    .select({ grant: oauthGrants, user: userTable })
    .from(oauthGrants)
    .innerJoin(userTable, eq(oauthGrants.userId, userTable.id))
    .where(and(eq(oauthGrants.accessHash, hash(token)), gt(oauthGrants.accessExpiresAt, now)))
    .limit(1);
  if (!row) return null;
  const u = row.user;
  if (u.banned && (!u.banExpires || u.banExpires > now)) return null;
  if (now.getTime() - row.grant.lastUsedAt.getTime() > TOUCH_EVERY_MS) {
    await db.update(oauthGrants).set({ lastUsedAt: now }).where(eq(oauthGrants.id, row.grant.id));
  }
  return {
    grantId: row.grant.id,
    clientId: row.grant.clientId,
    scopes: row.grant.scope.split(" "),
    user: { id: u.id, name: u.name, username: u.username ?? null, timezone: u.timezone || "UTC", nsfwMode: u.nsfwMode, showAdultCovers: u.showAdultCovers, mutedTags: u.mutedTags, streakGraceEnabled: u.streakGraceEnabled },
  };
}

/** RFC 7009: revoke the grant behind either of its tokens. Unknown tokens are silently fine. */
export async function revokeToken(token: string, clientId: string | null): Promise<void> {
  if (!TOKEN_RE.test(token)) return;
  const h = hash(token);
  const column = token.startsWith(ACCESS_PREFIX) ? oauthGrants.accessHash : oauthGrants.refreshHash;
  await db.delete(oauthGrants).where(and(eq(column, h), clientId ? eq(oauthGrants.clientId, clientId) : undefined));
}

// --- Settings: connected apps ---

export async function listGrants(userId: string) {
  return db
    .select({ id: oauthGrants.id, clientName: oauthClients.name, scope: oauthGrants.scope, createdAt: oauthGrants.createdAt, lastUsedAt: oauthGrants.lastUsedAt })
    .from(oauthGrants)
    .innerJoin(oauthClients, eq(oauthGrants.clientId, oauthClients.id))
    .where(and(eq(oauthGrants.userId, userId), gt(oauthGrants.refreshExpiresAt, new Date())))
    .orderBy(desc(oauthGrants.lastUsedAt));
}

/** Every connection a user has. Run on password reset, so a compromised account's connections end with it. */
export async function revokeAllGrants(userId: string): Promise<number> {
  const rows = await db.delete(oauthGrants).where(eq(oauthGrants.userId, userId)).returning({ id: oauthGrants.id });
  return rows.length;
}

export async function revokeGrant(userId: string, grantId: string): Promise<boolean> {
  const rows = await db
    .delete(oauthGrants)
    .where(and(eq(oauthGrants.id, grantId), eq(oauthGrants.userId, userId)))
    .returning({ id: oauthGrants.id });
  return rows.length > 0;
}

// --- Request validation shared by the consent page and its action ---

export interface AuthorizeRequest {
  clientId: string;
  clientName: string;
  redirectUri: string;
  codeChallenge: string;
  scope: string;
  state: string | null;
}

export type AuthorizeCheck =
  | { ok: true; request: AuthorizeRequest }
  /** Can't trust the redirect URI: show the error on our own page, never redirect. */
  | { ok: false; fatal: true; message: string }
  /** Redirect URI is trusted: send the error back to the client. */
  | { ok: false; fatal: false; redirectTo: string };

export async function checkAuthorizeRequest(p: Record<string, string | undefined>): Promise<AuthorizeCheck> {
  const clientId = p.client_id ?? "";
  const redirectUri = p.redirect_uri ?? "";
  const client = clientId ? await getClient(clientId) : undefined;
  if (!client) return { ok: false, fatal: true, message: "This app isn't registered with immersionlog." };
  if (!client.redirectUris.includes(redirectUri) || !isAllowedRedirectUri(redirectUri)) {
    return { ok: false, fatal: true, message: "This app asked to send you somewhere it didn't register." };
  }
  const state = p.state ?? null;
  const fail = (error: string, description: string) => {
    const url = new URL(redirectUri);
    url.searchParams.set("error", error);
    url.searchParams.set("error_description", description);
    if (state) url.searchParams.set("state", state);
    url.searchParams.set("iss", issuer());
    return { ok: false as const, fatal: false as const, redirectTo: url.toString() };
  };
  if (p.response_type !== "code") return fail("unsupported_response_type", "Only response_type=code is supported");
  const challenge = p.code_challenge ?? "";
  if (p.code_challenge_method !== "S256" || !/^[A-Za-z0-9_-]{43}$/.test(challenge)) {
    return fail("invalid_request", "PKCE with code_challenge_method=S256 is required");
  }
  const scope = parseScope(p.scope);
  if (!scope) return fail("invalid_scope", `Supported scopes: ${SCOPES.join(" ")}`);
  if (!isOurResource(p.resource)) return fail("invalid_target", "Unknown resource");
  if (state && state.length > 1000) return fail("invalid_request", "state is too long");
  return { ok: true, request: { clientId, clientName: client.name, redirectUri, codeChallenge: challenge, scope, state } };
}

/** The client's redirect URI with a code (or an error) appended. */
export function redirectWith(req: AuthorizeRequest, params: Record<string, string>): string {
  const url = new URL(req.redirectUri);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  if (req.state) url.searchParams.set("state", req.state);
  url.searchParams.set("iss", issuer());
  return url.toString();
}
