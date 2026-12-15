"use client";

import { useState } from "react";
import { Check, Copy, Download } from "lucide-react";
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
        <span className="text-xs font-medium text-muted-foreground">{label}</span>
        <Button type="button" size="sm" variant="ghost" onClick={copy} className="h-6 px-2 text-xs">
          {copied ? <Check className="size-3" /> : <Copy className="size-3" />}
          {copied ? "Copied" : "Copy"}
        </Button>
      </div>
      <pre className="overflow-x-auto rounded-md border bg-muted/40 p-2.5 font-mono text-[11px] leading-relaxed text-foreground">
        {code}
      </pre>
    </div>
  );
}

export function IntegrationsCard() {
  return (
    <div className="grid gap-5">
      <div className="grid gap-2.5 rounded-lg border bg-surface p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold">mpv auto-tracker (mpvacious / asbplayer compatible)</h3>
            <p className="text-xs text-muted-foreground">
              Logs unpaused anime &amp; drama watch time automatically and counts completed episodes (&ge;70% watched).
            </p>
          </div>
          <a
            href="/downloads/immersionlog-mpv.lua"
            download
            className="inline-flex h-8 items-center gap-1.5 rounded-md border bg-background px-3 text-xs font-medium hover:bg-muted/60"
          >
            <Download className="size-3.5" /> immersionlog-mpv.lua
          </a>
        </div>
        <p className="text-xs text-muted-foreground">
          Drop into <code className="font-mono text-[11px]">~/.config/mpv/scripts/immersionlog.lua</code> and save your extension key in{" "}
          <code className="font-mono text-[11px]">~/.config/mpv/script-opts/immersionlog.conf</code> (or press <kbd className="rounded border px-1 py-0.5 text-[10px]">Ctrl+Shift+L</kbd> to flush anytime):
        </p>
        <CopySnippet label="immersionlog.conf" code={MPV_CONF} />
      </div>

      <div className="grid gap-2.5 rounded-lg border bg-surface p-4">
        <div>
          <h3 className="text-sm font-semibold">Ttsu Reader · Mokuro · Yomitan · Custom Webhook</h3>
          <p className="text-xs text-muted-foreground">
            Any local reader script or automation can post sessions (plus character/page progress, lookup counts, and optional transcripts) to{" "}
            <code className="font-mono text-[11px]">POST /api/ext/webhook</code> using the same extension connection key. Browser Extension v2.1 also analyzes YouTube Japanese captions automatically while you watch.
          </p>
        </div>
        <CopySnippet label="Example webhook call" code={WEBHOOK_CURL} />
      </div>
    </div>
  );
}
