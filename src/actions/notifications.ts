"use server";

import { eq } from "drizzle-orm";
import { db } from "@/db";
import { user as userTable } from "@/db/schema";
import { requireUser } from "@/lib/session";

export async function markNotificationsRead(): Promise<void> {
  const user = await requireUser();
  await db.update(userTable).set({ notificationsReadAt: new Date() }).where(eq(userTable.id, user.id));
}
