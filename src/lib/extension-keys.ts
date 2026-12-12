import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt } from "drizzle-orm";
import { db } from "@/db";
import { session as sessionTable, user as userTable } from "@/db/schema";

/**
 * Keys for the browser extension (extension/ in the repo).
 *
 * A key is a session row of its own: the same table, revoked by "sign out everywhere"
 * like any session, so no schema change. What keeps it narrow:
 *
 * - It's only accepted from an `Authorization: Bearer` header (see bearerToken and
 *   src/lib/session.ts). Browsers never attach that header by themselves, so a page on
 *   another site can't make requests with it the way it could with a cookie.
 * - Only rows marked as extension keys are accepted that way, so a web session's
 *   token can't be replayed as a bearer token, and a key can't be used as a cookie:
 *   session cookies are signed with the server secret, and a key has no signature.
 * - Only a SHA-256 hash of the key is stored (as `ilxh_<hex>` in the token column), so
 *   the database never holds a usable key. Better Auth never authenticates with these
 *   rows; it only lists and deletes them, which works the same with a hash.
 * - The `ilx_` prefix makes a key recognisable if it's ever pasted somewhere it
 *   shouldn't be.
 */
export const EXTENSION_AGENT = "immersionlog-browser-extension";
const PREFIX = "ilx_";
const KEY_RE = /^ilx_[A-Za-z0-9_-]{43}$/;
const LIFETIME_DAYS = 180;
const DAY_MS = 86_400_000;

/** The bearer token from a request, if it's shaped like an extension key. */
export function bearerToken(h: Headers): string | null {
  const auth = h.get("authorization");
  if (!auth?.startsWith("Bearer ")) return null;
  const token = auth.slice(7).trim();
  return KEY_RE.test(token) ? token : null;
}

/** True when the request carries any Authorization: Bearer header, valid or not. */
export function hasBearer(h: Headers): boolean {
  return h.get("authorization")?.startsWith("Bearer ") ?? false;
}

function stored(key: string): string {
  return "ilxh_" + createHash("sha256").update(key).digest("hex");
}

export async function createExtensionKey(userId: string): Promise<string> {
  const token = PREFIX + randomBytes(32).toString("base64url");
  const now = new Date();
  await db.insert(sessionTable).values({
    id: randomBytes(18).toString("base64url"),
    token: stored(token),
    userId,
    userAgent: EXTENSION_AGENT,
    ipAddress: "",
    expiresAt: new Date(now.getTime() + LIFETIME_DAYS * DAY_MS),
    createdAt: now,
    updatedAt: now,
  });
  return token;
}

/**
 * The session and user behind an extension key, or null if it's unknown, expired,
 * revoked or the user is banned. A key in use keeps itself alive: once a day at most,
 * its expiry slides forward, so a key that's used never needs re-pasting.
 */
export async function findExtensionSession(token: string) {
  const now = new Date();
  const [row] = await db
    .select({ session: sessionTable, user: userTable })
    .from(sessionTable)
    .innerJoin(userTable, eq(sessionTable.userId, userTable.id))
    .where(and(eq(sessionTable.token, stored(token)), eq(sessionTable.userAgent, EXTENSION_AGENT), gt(sessionTable.expiresAt, now)))
    .limit(1);
  if (!row) return null;
  const { user } = row;
  if (user.banned && (!user.banExpires || user.banExpires > now)) return null;
  if (now.getTime() - row.session.updatedAt.getTime() > DAY_MS) {
    await db
      .update(sessionTable)
      .set({ expiresAt: new Date(now.getTime() + LIFETIME_DAYS * DAY_MS), updatedAt: now })
      .where(eq(sessionTable.id, row.session.id));
  }
  return row;
}

export async function countExtensionKeys(userId: string): Promise<number> {
  const rows = await db
    .select({ id: sessionTable.id })
    .from(sessionTable)
    .where(and(eq(sessionTable.userId, userId), eq(sessionTable.userAgent, EXTENSION_AGENT), gt(sessionTable.expiresAt, new Date())));
  return rows.length;
}

export async function revokeExtensionKeys(userId: string): Promise<number> {
  const rows = await db
    .delete(sessionTable)
    .where(and(eq(sessionTable.userId, userId), eq(sessionTable.userAgent, EXTENSION_AGENT)))
    .returning({ id: sessionTable.id });
  return rows.length;
}
