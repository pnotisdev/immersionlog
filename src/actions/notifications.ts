"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { user as userTable } from "@/db/schema";
import { requireUser } from "@/lib/session";
import type { ActionResult } from "./types";

export async function markNotificationsRead(): Promise<void> {
  const user = await requireUser();
  await db.update(userTable).set({ notificationsReadAt: new Date() }).where(eq(userTable.id, user.id));
}

export async function setSrsNudgesEnabled(enabled: boolean): Promise<ActionResult> {
  const user = await requireUser();
  await db.update(userTable).set({ srsNudgesEnabled: Boolean(enabled) }).where(eq(userTable.id, user.id));
  revalidatePath("/", "layout");
  return { ok: true, data: undefined };
}
