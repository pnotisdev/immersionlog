"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Check, Copy, KeyRound } from "lucide-react";
import { toast } from "sonner";
import { createExtensionKeyAction, revokeExtensionKeysAction } from "@/actions/extension";
import { useT } from "@/lib/i18n/client";
import { Button } from "@/components/ui/button";

/** Settings → Browser extension: make a key to paste into the extension, or disconnect them all. */
export function ExtensionKeys({ connected }: { connected: number }) {
  const t = useT();
  const router = useRouter();
  const [key, setKey] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [pending, startTransition] = useTransition();

  function create() {
    startTransition(async () => {
      const res = await createExtensionKeyAction();
      if (!res.ok) {
        toast.error(t(res.error));
        return;
      }
      setKey(res.data.key);
      setCopied(false);
      router.refresh();
    });
  }

  function revoke() {
    if (!confirm(t("Disconnect every browser extension from your account? You'd need a new key to connect again."))) return;
    startTransition(async () => {
      const res = await revokeExtensionKeysAction();
      if (!res.ok) toast.error(t(res.error));
      else {
        setKey(null);
        toast(res.data.revoked ? t("Disconnected {n} browser|Disconnected {n} browsers", { n: res.data.revoked }) : t("Nothing was connected"));
        router.refresh();
      }
    });
  }

  async function copy() {
    if (!key) return;
    try {
      await navigator.clipboard.writeText(key);
      setCopied(true);
    } catch {
      toast.error(t("Couldn't copy. Select the key and copy it by hand."));
    }
  }

  return (
    <div className="grid gap-3">
      {key ? (
        <div className="rounded-lg border border-primary/40 bg-accent/40 p-3">
          <p className="text-sm font-medium">{t("Your connection key")}</p>
          <p className="mt-0.5 text-xs text-muted-foreground">{t("Paste it into the extension. It's shown only once; treat it like a password.")}</p>
          <div className="mt-2 flex items-center gap-2">
            <code className="min-w-0 flex-1 truncate rounded-md border border-border bg-surface px-2 py-1.5 font-mono text-xs select-all">{key}</code>
            <Button size="sm" variant="outline" onClick={copy}>
              {copied ? <Check /> : <Copy />} {copied ? t("Copied") : t("Copy")}
            </Button>
          </div>
        </div>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" onClick={create} disabled={pending}>
          <KeyRound /> {key ? t("Make another key") : t("Create a connection key")}
        </Button>
        {connected > 0 && (
          <Button size="sm" variant="outline" onClick={revoke} disabled={pending}>
            {t("Disconnect {x}", { x: connected === 1 ? t("the connected browser") : t("all {connected} browsers", { connected }) })}
          </Button>
        )}
      </div>
      <p className="text-xs text-muted-foreground">
        {t("{x} A key can only start, stop and log time. It can't change your settings, export your data or sign in to the site.", { x: connected > 0 ? t("{n} browser connected.|{n} browsers connected.", { n: connected }) : t("No browsers connected.") })}
      </p>
    </div>
  );
}
