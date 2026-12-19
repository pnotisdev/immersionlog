import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { db } from "@/db";
import { refreshPendingItems } from "@/lib/pending-details";

/**
 * Nightly: fill in titles that were added while their source was down (src/lib/pending-details.ts).
 * A few dozen lookups at most, each cached for a day by lookupExternal.
 */
export async function GET(request: NextRequest) {
  const configured = process.env.CRON_SECRET;
  if (!configured) return NextResponse.json({ error: "CRON_SECRET is not configured" }, { status: 503 });
  const provided = request.nextUrl.searchParams.get("secret") ?? request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!provided || !sameSecret(provided, configured)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return NextResponse.json(await refreshPendingItems(db));
}

function sameSecret(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
