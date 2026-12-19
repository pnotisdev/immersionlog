import { AnkiConnectError } from "@/lib/ankiconnect";
import type { useT } from "@/lib/i18n/client";

/** What to tell the user when AnkiConnect can't be reached, in their language. */
export function ankiErrorText(err: unknown, t: ReturnType<typeof useT>): string {
  if (!(err instanceof AnkiConnectError)) return t("Could not connect to AnkiConnect.");
  switch (err.code) {
    case "blocked":
      return t(
        "Chrome is blocking this site from reaching Anki. Click the icon left of the address bar, open Site settings, set Local network access to Allow, then try again.",
      );
    case "permission":
      return t("Chrome needs your permission for this site to reach Anki on this computer. Click Test connection and choose Allow when Chrome asks.");
    case "unreachable":
    case "timeout":
      return t(
        "Nothing answered at {url}. Make sure Anki is open with AnkiConnect (2055492159) installed, the port matches webBindPort in AnkiConnect's config (8765 unless you changed it), and https://immersionlog.com is in webCorsOriginList.",
        { url: err.endpoint },
      );
    case "invalid-url":
      return t("AnkiConnect URL must be http://127.0.0.1 or http://localhost.");
    default:
      return err.message;
  }
}
