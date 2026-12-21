import { NextResponse, type NextRequest } from "next/server";
import { db } from "@/db";
import { rejectUnlessCron } from "@/lib/cron-auth";
import { refreshPendingItems } from "@/lib/pending-details";

/**
 * Nightly: fill in titles that were added while their source was down (src/lib/pending-details.ts).
 * A few dozen lookups at most, each cached for a day by lookupExternal.
 */
export async function GET(request: NextRequest) {
  const rejected = rejectUnlessCron(request);
  if (rejected) return rejected;
  return NextResponse.json(await refreshPendingItems(db));
}
