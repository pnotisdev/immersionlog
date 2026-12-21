"use client";

import { useState } from "react";
import { X } from "lucide-react";
import { EXTENSION_BANNER_COOKIE, FIREFOX_ADDON_URL } from "@/lib/extension-banner";
import { useT } from "@/lib/i18n/client";

/** A strip above the app for members who haven't connected the browser extension. */
export function ExtensionBanner() {
  const t = useT();
  const [open, setOpen] = useState(true);
  if (!open) return null;
  function dismiss() {
    document.cookie = `${EXTENSION_BANNER_COOKIE}=hidden; path=/; max-age=${60 * 60 * 24 * 365}; samesite=lax`;
    setOpen(false);
  }
  return (
    <div className="border-b border-border bg-surface text-sm">
      <div className="flex items-center gap-3 px-4 py-2 sm:px-6">
        <p className="min-w-0 flex-1 text-muted-foreground">
          {t("The immersionlog extension is on Firefox Add-ons. It logs YouTube, Netflix, Crunchyroll and asbplayer for you, Japanese only. Chrome is coming soon.")}{" "}
          <a href={FIREFOX_ADDON_URL} target="_blank" rel="noopener noreferrer" className="font-medium whitespace-nowrap text-primary hover:underline">
            {t("Get it for Firefox")} →
          </a>
        </p>
        <button type="button" onClick={dismiss} aria-label={t("Hide this")} title={t("Hide this")} className="shrink-0 rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground">
          <X className="size-4" />
        </button>
      </div>
    </div>
  );
}
