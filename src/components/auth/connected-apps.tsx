"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { toast } from "sonner";
import { revokeConnectedAppAction } from "@/actions/oauth";
import { useT } from "@/lib/i18n/client";
import { Button } from "@/components/ui/button";
import { CopyButton } from "@/components/ui/copy-button";

export interface ConnectedApp {
  id: string;
  clientName: string;
  createdAt: string;
  lastUsedAt: string;
}

const date = (iso: string) => new Date(iso).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });

/** Settings → Connect to Claude: the MCP URL to paste, and every app that has read access, each one revocable. */
export function ConnectedApps({ apps, mcpUrl }: { apps: ConnectedApp[]; mcpUrl: string }) {
  const t = useT();
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  function revoke(app: ConnectedApp) {
    if (!confirm(t("Disconnect {clientName}? It loses access right away.", { clientName: app.clientName }))) return;
    startTransition(async () => {
      const res = await revokeConnectedAppAction(app.id);
      if (!res.ok) toast.error(t(res.error));
      else toast(t("Disconnected {clientName}", { clientName: app.clientName }));
      router.refresh();
    });
  }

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
                  {t("Read-only · connected {x} · last used {x2}", { x: date(app.createdAt), x2: date(app.lastUsedAt) })}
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
    </div>
  );
}
