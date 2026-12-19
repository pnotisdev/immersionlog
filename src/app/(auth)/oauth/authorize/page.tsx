import Link from "next/link";
import { redirect } from "next/navigation";
import { AuthPanel } from "@/components/auth/auth-panel";
import { ConsentForm } from "@/components/auth/consent-form";
import { checkAuthorizeRequest } from "@/lib/oauth";
import { getSession } from "@/lib/session";

export const metadata = { title: "Connect an app", robots: { index: false, follow: false } };

/** What a grant reaches, shown on the consent screen. Keep in step with src/lib/mcp-tools.ts and src/lib/mcp. */
const CAN_READ = [
  "Your immersion stats, streaks and totals",
  "Your logged sessions, including their notes",
  "Your library, goals and milestones",
  "Your grammar and kanji review progress",
  "Your Discover picks, level, reading speed and content settings",
];
const CAN_WRITE = ["Start, pause, resume, and stop your live timer", "Log new immersion sessions on your behalf"];
const CAN_LIST = ["See, create and edit your lists, including private ones", "Add titles to your library as planned"];
const CAN_VOCABULARY = ["See and edit your Known and Studying word lists"];
const CANNOT = [
  "Delete your lists or your logged time",
  "Delete your account or change your settings",
  "See your email or password",
  "See other people's private data",
];

/** OAuth 2.1 authorization endpoint: the consent screen an MCP client (Claude) sends the user to. */
export default async function AuthorizePage({ searchParams }: PageProps<"/oauth/authorize">) {
  const raw = await searchParams;
  const params = Object.fromEntries(Object.entries(raw).flatMap(([k, v]) => (typeof v === "string" ? [[k, v]] : []))) as Record<string, string>;

  const check = await checkAuthorizeRequest(params);
  if (!check.ok && !check.fatal) redirect(check.redirectTo);
  if (!check.ok) {
    return (
      <AuthPanel title="Can't connect this app" description={check.message}>
        <Link href="/dashboard" className="text-sm font-medium text-primary underline-offset-4 hover:underline">
          Back to immersionlog
        </Link>
      </AuthPanel>
    );
  }

  const session = await getSession();
  if (!session) {
    const here = `/oauth/authorize?${new URLSearchParams(params).toString()}`;
    redirect(`/login?next=${encodeURIComponent(here)}`);
  }

  const { request } = check;
  const destination = new URL(request.redirectUri);
  const local = destination.protocol === "http:";
  const scopes = request.scope.split(" ");
  const canItems = [...CAN_READ, ...(scopes.includes("write") ? CAN_WRITE : []), ...(scopes.includes("lists") ? CAN_LIST : []), ...(scopes.includes("vocabulary") ? CAN_VOCABULARY : [])];

  return (
    <AuthPanel
      title={<>Connect {request.clientName} to immersionlog?</>}
      description={
        <>
          Signed in as <span className="font-medium text-foreground">{session.user.name}</span>. The app gets{" "}
          {canItems.length > CAN_READ.length ? "the access below" : "read-only access"} until you disconnect it in Settings.
        </>
      }
    >
      <div className="grid gap-5 text-sm">
        <div>
          <p className="font-medium">It will be able to</p>
          <ul className="mt-1.5 grid gap-1 text-muted-foreground">
            {canItems.map((c) => (
              <li key={c}>· {c}</li>
            ))}
          </ul>
        </div>
        <div>
          <p className="font-medium">It won&apos;t be able to</p>
          <ul className="mt-1.5 grid gap-1 text-muted-foreground">
            {CANNOT.map((c) => (
              <li key={c}>· {c}</li>
            ))}
          </ul>
        </div>
        <p className="rounded-lg border border-border bg-surface-2/60 p-3 text-xs text-muted-foreground">
          The app named itself &ldquo;{request.clientName}&rdquo;. You&apos;ll be sent back to{" "}
          <span className="font-mono text-foreground">{local ? `${destination.host} (an app on this computer)` : destination.host}</span>. Only allow
          this if you just started connecting it yourself.
        </p>
        <ConsentForm params={params} />
      </div>
    </AuthPanel>
  );
}
