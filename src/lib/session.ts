import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";
import { cache } from "react";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "./auth";
import { hasBearer } from "./extension-keys";

type Session = Awaited<ReturnType<typeof auth.api.getSession>>;

/**
 * The browser extension's session, set only by the /api/ext routes while they handle a
 * request (see src/app/api/ext/[action]/route.ts). Scoping it this way means an
 * extension key works for exactly what the extension does — timers and logging — and
 * nowhere else: not the data export, not settings, not any page.
 */
const extensionSession = new AsyncLocalStorage<NonNullable<Session>>();

export function runAsExtension<T>(session: NonNullable<Session>, fn: () => Promise<T>): Promise<T> {
  return extensionSession.run(session, fn);
}

/** Per-request memoized session lookup. */
export const getSession = cache(async (): Promise<Session> => {
  const ext = extensionSession.getStore();
  if (ext) return ext;
  const h = await headers();
  // A bearer header outside /api/ext is never a credential, and never falls back to
  // whatever cookie came with it.
  if (hasBearer(h)) return null;
  // Fast path for anonymous requests (public pages, bots, static-like routes): avoid
  // calling Better Auth when no session cookie is present.
  const cookie = h.get("cookie");
  if (!cookie || !cookie.includes("better-auth.session_token")) return null;
  return auth.api.getSession({ headers: h });
});

/** For server components & actions on protected routes. Redirects to /login if signed out. */
export async function requireUser() {
  const session = await getSession();
  if (!session) redirect("/login");
  return session.user;
}
