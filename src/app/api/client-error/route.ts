import { NextResponse, type NextRequest } from "next/server";
import { createRateLimiter } from "@/lib/rate-limit";

/**
 * Browser-side crashes, written to the server log. An error thrown while React renders
 * in the browser (a client-side navigation, an effect) never reaches the server on its
 * own, so without this the only record of it is the visitor's console. Unauthenticated
 * on purpose (it must work on public pages and when the session is the problem), so it
 * is capped hard: small bodies, truncated fields, one line per report, and a per-IP rate
 * limit so it can't be used to flood the log.
 */
// A page with one recurring CSP violation can send a burst of reports on load.
const limiter = createRateLimiter({ limit: 30, windowMs: 60_000 });
const MAX_BODY = 8_000;

function clip(v: unknown, n: number): string {
  return typeof v === "string" ? v.slice(0, n) : "";
}

export async function POST(request: NextRequest) {
  // The first hop nginx adds is the client; anything before it is caller-supplied.
  const ip = request.headers.get("x-forwarded-for")?.split(",").pop()?.trim() || "unknown";
  if (!limiter(ip).allowed) return new NextResponse(null, { status: 429 });

  const text = await request.text();
  if (text.length > MAX_BODY) return new NextResponse(null, { status: 413 });
  let body: Record<string, unknown>;
  try {
    body = JSON.parse(text);
  } catch {
    return new NextResponse(null, { status: 400 });
  }

  // CSP violation reports (report-uri in next.config.ts) arrive as { "csp-report": {…} }.
  const csp = body["csp-report"] as Record<string, unknown> | undefined;
  if (csp && typeof csp === "object") {
    console.error(
      "[csp-report]",
      JSON.stringify({
        directive: clip(csp["violated-directive"] ?? csp["effective-directive"], 120),
        blocked: clip(csp["blocked-uri"], 300),
        source: clip(csp["source-file"], 300),
        page: clip(csp["document-uri"], 300),
        sample: clip(csp["script-sample"], 120),
        ua: clip(request.headers.get("user-agent"), 200),
      }),
    );
    return new NextResponse(null, { status: 204 });
  }

  const report = {
    message: clip(body.message, 500),
    digest: clip(body.digest, 64),
    where: clip(body.where, 80),
    path: clip(body.path, 300),
    stack: clip(body.stack, 3000),
    componentStack: clip(body.componentStack, 1500),
    ua: clip(request.headers.get("user-agent"), 200),
  };
  // JSON keeps a multi-line stack on one log line, so a report can't forge other log entries.
  console.error("[client-error]", JSON.stringify(report));
  return new NextResponse(null, { status: 204 });
}
