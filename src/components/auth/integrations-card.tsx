"use client";

import { useState } from "react";
import { Check, Copy, Download } from "lucide-react";
import { useT } from "@/lib/i18n/client";
import { rich } from "@/lib/i18n/rich";
import { Button } from "@/components/ui/button";

const MPV_CONF = `api_key=ilx_your_connection_key_here
api_url=https://immersionlog.com
min_seconds=60
media_type=anime
count_episodes=yes`;

const WEBHOOK_CURL = `curl -X POST https://immersionlog.com/api/ext/webhook \\
  -H "Authorization: Bearer ilx_your_connection_key_here" \\
  -H "Content-Type: application/json" \\
  -d '{"tool":"ttsu","mediaType":"book","title":"コンビニ人間","durationSeconds":1800,"amount":9500,"amountUnit":"characters","lookups":14}'`;

function CopySnippet({ label, code }: { label: string; code: string }) {
  const t = useT();
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* clipboard blocked */
    }
  }

  return (
    <div className="grid gap-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-muted-foreground">{t(label)}</span>
        <Button type="button" size="sm" variant="ghost" onClick={copy} className="h-6 px-2 text-xs">
          {copied ? <Check className="size-3" /> : <Copy className="size-3" />}
          {copied ? t("Copied") : t("Copy")}
        </Button>
      </div>
      <pre className="overflow-x-auto rounded-md border bg-muted/40 p-2.5 font-mono text-[11px] leading-relaxed text-foreground">
        {code}
      </pre>
    </div>
  );
}

export function IntegrationsCard() {
  const t = useT();
  return (
    <div className="grid gap-5">
      <div className="grid gap-2.5 rounded-lg border bg-surface p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold">{t("mpv auto-tracker (mpvacious / asbplayer compatible)")}</h3>
            <p className="text-xs text-muted-foreground">
              {t("Logs unpaused anime & drama watch time automatically and counts completed episodes (≥70% watched).")}
            </p>
          </div>
          <a
            href="/downloads/immersionlog-mpv.lua"
            download
            className="inline-flex h-8 items-center gap-1.5 rounded-md border bg-background px-3 text-xs font-medium hover:bg-muted/60"
          >
            <Download className="size-3.5" /> {t("immersionlog-mpv.lua")}
          </a>
        </div>
        <p className="text-xs text-muted-foreground">
          {rich(t("Drop into <c>~/.config/mpv/scripts/immersionlog.lua</c> and save your extension key in <c2>~/.config/mpv/script-opts/immersionlog.conf</c2> (or press <k>Ctrl+Shift+L</k> to flush anytime):"), {
            c: (c) => <code className="font-mono text-[11px]">{c}</code>,
            c2: (c) => <code className="font-mono text-[11px]">{c}</code>,
            k: (c) => <kbd className="rounded border px-1 py-0.5 text-[10px]">{c}</kbd>,
          })}
        </p>
        <CopySnippet label={t("immersionlog.conf")} code={MPV_CONF} />
      </div>

      <div className="grid gap-2.5 rounded-lg border bg-surface p-4">
        <div>
          <h3 className="text-sm font-semibold">{t("Ttsu Reader · Mokuro · Yomitan · Custom Webhook")}</h3>
          <p className="text-xs text-muted-foreground">
            {rich(t("Any local reader script or automation can post sessions (plus character/page progress, lookup counts, and optional transcripts) to <c>POST /api/ext/webhook</c> using the same extension connection key. Browser Extension v2.1 also analyzes YouTube Japanese captions automatically while you watch."), {
              c: (c) => <code className="font-mono text-[11px]">{c}</code>,
            })}
          </p>
        </div>
        <CopySnippet label={t("Example webhook call")} code={WEBHOOK_CURL} />
      </div>
    </div>
  );
}
