"use server";

import { revalidatePath } from "next/cache";
import { countExtensionKeys, createExtensionKey, revokeExtensionKeys } from "@/lib/extension-keys";
import { createRateLimiter } from "@/lib/rate-limit";
import { requireUser } from "@/lib/session";
import type { ActionResult } from "./types";

// A person connects a browser or two; nobody needs dozens of keys a minute.
const keyLimit = createRateLimiter({ limit: 5, windowMs: 10 * 60_000 });
const MAX_KEYS = 10;

/** A new key for the browser extension. Shown to the user once; only its hash is stored. */
export async function createExtensionKeyAction(): Promise<ActionResult<{ key: string }>> {
  const user = await requireUser();
  if (!keyLimit(user.id).allowed) return { ok: false, error: "Too many keys at once. Try again in a few minutes." };
  if ((await countExtensionKeys(user.id)) >= MAX_KEYS) {
    return { ok: false, error: `You already have ${MAX_KEYS} connected browsers. Disconnect them first.` };
  }
  const key = await createExtensionKey(user.id);
  revalidatePath("/settings");
  return { ok: true, data: { key } };
}

/** Sign every browser extension out of this account. */
export async function revokeExtensionKeysAction(): Promise<ActionResult<{ revoked: number }>> {
  const user = await requireUser();
  const revoked = await revokeExtensionKeys(user.id);
  revalidatePath("/settings");
  return { ok: true, data: { revoked } };
}
