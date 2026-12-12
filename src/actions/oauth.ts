"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { checkAuthorizeRequest, createAuthorizationCode, redirectWith, revokeGrant } from "@/lib/oauth";
import { createRateLimiter } from "@/lib/rate-limit";
import { requireUser } from "@/lib/session";
import type { ActionResult } from "./types";

const approveLimit = createRateLimiter({ limit: 20, windowMs: 10 * 60_000 });
const paramsSchema = z.record(z.string().max(100), z.string().max(2000)).refine((p) => Object.keys(p).length <= 20);

/**
 * The consent screen's Allow / Deny. Every parameter is checked again here, not taken
 * from what the page rendered: the form posts back the raw query, and a tampered one
 * fails the same checks the page ran. Returns where to send the browser next.
 */
export async function decideAuthorizationAction(rawParams: Record<string, string>, allow: boolean): Promise<ActionResult<{ url: string }>> {
  const user = await requireUser();
  // Server action arguments come straight off the wire; don't trust their types.
  const parsed = paramsSchema.safeParse(rawParams);
  if (!parsed.success || typeof allow !== "boolean") return { ok: false, error: "Invalid request" };
  const params = parsed.data;
  if (!approveLimit(user.id).allowed) return { ok: false, error: "Too many attempts. Try again in a few minutes." };
  const check = await checkAuthorizeRequest(params);
  if (!check.ok) return check.fatal ? { ok: false, error: check.message } : { ok: true, data: { url: check.redirectTo } };
  const req = check.request;
  if (!allow) return { ok: true, data: { url: redirectWith(req, { error: "access_denied", error_description: "The user denied access" }) } };
  const code = await createAuthorizationCode({
    clientId: req.clientId,
    userId: user.id,
    redirectUri: req.redirectUri,
    codeChallenge: req.codeChallenge,
    scope: req.scope,
  });
  return { ok: true, data: { url: redirectWith(req, { code }) } };
}

/** Settings → Connected apps: disconnect one. */
export async function revokeConnectedAppAction(grantId: string): Promise<ActionResult> {
  const user = await requireUser();
  if (typeof grantId !== "string" || grantId.length > 64) return { ok: false, error: "Unknown connection" };
  const removed = await revokeGrant(user.id, grantId);
  revalidatePath("/settings");
  return removed ? { ok: true, data: undefined } : { ok: false, error: "That connection was already removed" };
}
