import { index, jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { user } from "./auth";

/**
 * The OAuth 2.1 authorization server behind the MCP endpoint (src/lib/oauth.ts,
 * src/app/api/mcp/route.ts), which lets a user connect immersionlog to Claude.
 *
 * Every secret (authorization code, access token, refresh token) is stored only as a
 * SHA-256 hash, the same as extension keys (src/lib/extension-keys.ts), so the database
 * never holds anything usable as a credential. All three tables cascade on user
 * deletion; clients are shared and owned by nobody.
 */

/**
 * A dynamically registered client (RFC 7591). Public clients only: there's no client
 * secret, and every authorization needs PKCE. Which redirect URIs a client may register
 * is limited by an allowlist (src/lib/oauth.ts), so a stranger can't register a
 * look-alike client that sends codes to their own server.
 */
export const oauthClients = pgTable("oauth_clients", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  redirectUris: jsonb("redirect_uris").$type<string[]>().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** A single-use authorization code, valid for a few minutes. Deleted when redeemed. */
export const oauthCodes = pgTable(
  "oauth_codes",
  {
    codeHash: text("code_hash").primaryKey(),
    clientId: text("client_id")
      .notNull()
      .references(() => oauthClients.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    redirectUri: text("redirect_uri").notNull(),
    codeChallenge: text("code_challenge").notNull(),
    scope: text("scope").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (t) => [index("oauth_codes_expires_idx").on(t.expiresAt)],
);

/**
 * One approved connection: a user let a client read their data. Holds the current
 * access and refresh token hashes; refreshing rotates both in place, so an old refresh
 * token stops working the moment a new one is issued. Deleting the row (Settings →
 * Connected apps, or "sign out everywhere") revokes the connection outright.
 */
export const oauthGrants = pgTable(
  "oauth_grants",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    clientId: text("client_id")
      .notNull()
      .references(() => oauthClients.id, { onDelete: "cascade" }),
    scope: text("scope").notNull(),
    accessHash: text("access_hash").notNull().unique(),
    accessExpiresAt: timestamp("access_expires_at", { withTimezone: true }).notNull(),
    refreshHash: text("refresh_hash").notNull().unique(),
    refreshExpiresAt: timestamp("refresh_expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("oauth_grants_user_idx").on(t.userId)],
);
