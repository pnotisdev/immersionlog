import "server-only";
import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";

/**
 * The gate in front of every /api/cron route: the response to send back when the request
 * may not run the job, or null when it may. Prefer the Authorization header, as
 * scripts/run-cron.sh does; a `?secret=` ends up in access logs.
 */
export function rejectUnlessCron(request: NextRequest): NextResponse | null {
  const configured = process.env.CRON_SECRET;
  if (!configured) return NextResponse.json({ error: "CRON_SECRET is not configured" }, { status: 503 });
  const provided = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") || request.nextUrl.searchParams.get("secret");
  if (!provided || !sameSecret(provided, configured)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return null;
}

function sameSecret(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
