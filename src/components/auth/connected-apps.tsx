"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { toast } from "sonner";
import { revokeConnectedAppAction } from "@/actions/oauth";
import { formatDate } from "@/lib/format";
import { useT } from "@/lib/i18n/client";
import { Button } from "@/components/ui/button";
import { CopyButton } from "@/components/ui/copy-button";

export interface ConnectedApp {
  id: string;
  clientName: string;
  /** What the user approved: read, write (timers and logging), lists, vocabulary (word lists). */
  scopes: string[];
  /** Days (YYYY-MM-DD) in the user's time zone, so the server and the browser print the same date. */
  createdAt: string;
  lastUsedAt: string;
}

/** Settings → Connect to Claude: the MCP URL to paste, and every connected app with what it may do, each one revocable. */
export function ConnectedApps({ apps, mcpUrl }: { apps: ConnectedApp[]; mcpUrl: string }) {
  const t = useT();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const date = (day: string) => formatDate(day, t.locale);

  function revoke(app: ConnectedApp) {
    if (!confirm(t("Disconnect {clientName}? It loses access right away.", { clientName: app.clientName }))) return;
    startTransition(async () => {
      const res = await revokeConnectedAppAction(app.id);
      if (!res.ok) toast.error(t(res.error));
      else toast(t("Disconnected {clientName}", { clientName: app.clientName }));
      router.refresh();
    });
  }

  const access = (scopes: string[]) => {
    const can = [scopes.includes("write") && t("logs time"), scopes.includes("lists") && t("edits lists"), scopes.includes("vocabulary") && t("edits word lists")].filter(Boolean);
    return can.length ? can.join(" · ") : t("Read-only");
  };
  const older = apps.some((app) => !app.scopes.includes("lists"));
  const beforeWords = !older && apps.some((app) => !app.scopes.includes("vocabulary"));

  return (
    <div className="grid gap-3">
      <div className="flex items-center gap-2">
        <code className="min-w-0 flex-1 truncate rounded-md border border-border bg-surface px-2 py-1.5 font-mono text-xs select-all">{mcpUrl}</code>
        <CopyButton value={mcpUrl} label={t("Copy URL")} />
      </div>
      {apps.length > 0 ? (
        <ul className="divide-y divide-border rounded-lg border border-border">
          {apps.map((app) => (
            <li key={app.id} className="flex items-center gap-3 px-3 py-2.5 text-sm">
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{app.clientName}</p>
                <p className="text-xs text-muted-foreground">
                  {access(app.scopes)} · {t("connected {x} · last used {x2}", { x: date(app.createdAt), x2: date(app.lastUsedAt) })}
                </p>
              </div>
              <Button size="sm" variant="outline" onClick={() => revoke(app)} disabled={pending}>
                {t("Disconnect")}
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-xs text-muted-foreground">{t("No apps connected.")}</p>
      )}
      {older && <p className="text-xs text-muted-foreground">{t("To let an app create and edit your lists, disconnect it here and connect it again.")}</p>}
      {beforeWords && <p className="text-xs text-muted-foreground">{t("To let an app see and edit your word lists, disconnect it here and connect it again.")}</p>}
    </div>
  );
}
