"use server";

import type { TrackerData } from "@/components/tracker/types";
import { requireUser } from "@/lib/session";
import { getTrackerData } from "@/lib/tracker-data";

/** Loaded when the quick-add dialog opens, so pages that never open it never pay for the library. */
export async function loadTrackerData(): Promise<TrackerData> {
  const user = await requireUser();
  return getTrackerData(user.id, user.timezone ?? "UTC");
}
