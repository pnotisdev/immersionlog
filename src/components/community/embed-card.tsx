"use client";

import { useState } from "react";
import { Panel } from "@/components/layout/panel";
import { CopyButton } from "@/components/ui/copy-button";
import { cn } from "@/lib/utils";

/**
 * "Put your stats on your GitHub/blog/forum signature": the /u/<name>/card.svg image
 * plus paste-ready snippets with live dark/light theme preview.
 */
export function EmbedCard({ base, username }: { base: string; username: string }) {
  const [theme, setTheme] = useState<"dark" | "light">("dark");
  const profile = `${base}/u/${username}`;
  const img = theme === "light" ? `${profile}/card.svg?theme=light` : `${profile}/card.svg`;

  const snippets = [
    { label: "Markdown", hint: "GitHub, Reddit, Notion", value: `[![Japanese immersion on immersionlog](${img})](${profile})` },
    { label: "HTML", hint: "Blogs, websites", value: `<a href="${profile}"><img src="${img}" alt="Japanese immersion on immersionlog" width="495" height="195"></a>` },
    { label: "BBCode", hint: "Forums", value: `[url=${profile}][img]${img}[/img][/url]` },
  ];

  return (
    <Panel
      title="Embed your stats"
      description="A live card for your GitHub, blog or forum signature. Updates as you log."
      action={
        <div role="group" aria-label="Card theme" className="inline-flex rounded-md border border-border bg-surface-2 p-0.5 text-xs">
          {(["dark", "light"] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTheme(t)}
              className={cn(
                "rounded-xs px-2.5 py-1 capitalize transition-colors",
                theme === t ? "bg-surface font-medium text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {t}
            </button>
          ))}
        </div>
      }
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- our own SVG route, not an optimisable photo */}
      <img src={img} alt="Your immersionlog stats card" width={495} height={195} className="h-auto w-full max-w-[495px] rounded-md" />
      <ul className="mt-4 grid gap-3">
        {snippets.map((s) => (
          <li key={s.label} className="grid gap-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-medium">
                {s.label} <span className="text-meta font-normal text-dim">· {s.hint}</span>
              </span>
              <CopyButton value={s.value} label="Copy" copiedLabel="Copied" />
            </div>
            <code className="block truncate rounded-sm bg-muted px-2 py-1.5 font-mono text-micro text-muted-foreground">{s.value}</code>
          </li>
        ))}
      </ul>
    </Panel>
  );
}
