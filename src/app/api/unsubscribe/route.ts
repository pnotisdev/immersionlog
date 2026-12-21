import { eq } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { db } from "@/db";
import { user } from "@/db/schema";
import { verifyUnsubscribeToken } from "@/lib/unsubscribe-token";

function page(body: string, status: number) {
  return new NextResponse(
    `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>immersionlog</title>
<style>:root{color-scheme:light dark;--bg:#f7f8fa;--ink:#17191c;--text:#525760}
@media (prefers-color-scheme:dark){:root{--bg:#111214;--ink:#eceef0;--text:#9ea4ae}}
*{box-sizing:border-box}body{font-family:system-ui,sans-serif;background:var(--bg);color:var(--ink);display:flex;min-height:100vh;align-items:center;justify-content:center;margin:0;padding:24px}
.card{max-width:420px;text-align:center}h1{font-size:1.1rem;margin:0 0 8px}p{color:var(--text);line-height:1.5;margin:0}</style>
</head><body><div class="card"><h1>immersionlog</h1><p>${body}</p></div></body></html>`,
    { status, headers: { "Content-Type": "text/html; charset=utf-8" } },
  );
}

/**
 * No-login unsubscribe link target for the new-follower email (src/actions/social.ts).
 * GET (not POST) is deliberate — this is the standard "click the link in the email"
 * unsubscribe pattern, which can't do anything but a plain navigation. The token proves
 * the click came from an email actually sent to this user; see src/lib/unsubscribe-token.ts.
 */
export async function GET(request: NextRequest) {
  const token = request.nextUrl.searchParams.get("token");
  const userId = token ? verifyUnsubscribeToken(token) : null;
  if (!userId) {
    return page("This unsubscribe link is invalid or has expired.", 400);
  }

  await db.update(user).set({ emailNotifications: false }).where(eq(user.id, userId));
  return page("You&rsquo;ve been unsubscribed from immersionlog emails. You can turn them back on anytime from Settings.", 200);
}

/**
 * RFC 8058 one-click unsubscribe: mail clients (Gmail's "Unsubscribe" button) POST to
 * the List-Unsubscribe URL with no user interaction, so this only needs the token.
 */
export async function POST(request: NextRequest) {
  const token = request.nextUrl.searchParams.get("token");
  const userId = token ? verifyUnsubscribeToken(token) : null;
  if (!userId) return new NextResponse(null, { status: 400 });
  await db.update(user).set({ emailNotifications: false }).where(eq(user.id, userId));
  return new NextResponse(null, { status: 200 });
}
