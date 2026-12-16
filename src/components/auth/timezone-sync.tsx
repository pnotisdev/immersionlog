"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { toast } from "sonner";
import { authClient } from "@/lib/auth-client";
import { useT } from "@/lib/i18n/client";

const COOKIE_NAME = "il-pending-tz";
const PROMPTED_KEY = "il-tz-prompted";

function readPendingTzCookie(): string | null {
  const prefix = `${COOKIE_NAME}=`;
  for (const part of document.cookie.split(";")) {
    const trimmed = part.trim();
    if (trimmed.startsWith(prefix)) return decodeURIComponent(trimmed.slice(prefix.length));
  }
  return null;
}

function clearPendingTzCookie() {
  document.cookie = `${COOKIE_NAME}=; path=/; max-age=0; SameSite=Lax`;
}

/**
 * Keeps Google OAuth signups out of UTC: applies the pending browser timezone cookie
 * automatically on first landing, or offers a one-click toast switch for existing
 * accounts still on UTC.
 */
export function TimezoneSync({ currentTimezone }: { currentTimezone: string }) {
  const router = useRouter();
  const t = useT();

  useEffect(() => {
    const browserTz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const pendingTz = readPendingTzCookie();
    if (pendingTz) clearPendingTzCookie();

    if (!browserTz || browserTz === "UTC" || browserTz === "Etc/UTC" || currentTimezone !== "UTC") {
      return;
    }

    if (pendingTz) {
      const targetTz = pendingTz !== "UTC" && pendingTz !== "Etc/UTC" ? pendingTz : browserTz;
      void authClient.updateUser({ timezone: targetTz }).then((res) => {
        if (!res?.error) {
          toast.success(t("Timezone set to {tz}", { tz: targetTz }), {
            description: t("You can change this any time in Settings."),
          });
          router.refresh();
        }
      });
      return;
    }

    try {
      if (localStorage.getItem(PROMPTED_KEY) === "1") return;
      localStorage.setItem(PROMPTED_KEY, "1");
    } catch {
      return;
    }

    toast(t("Your timezone is set to UTC"), {
      description: t("Switch to {tz} so daily streaks line up with your local day?", { tz: browserTz }),
      duration: 12_000,
      action: {
        label: t("Switch"),
        onClick: () => {
          void authClient.updateUser({ timezone: browserTz }).then((res) => {
            if (res?.error) {
              toast.error(t(res.error.message ?? "Could not update timezone"));
              return;
            }
            toast.success(t("Timezone updated to {tz}", { tz: browserTz }));
            router.refresh();
          });
        },
      },
    });
  }, [currentTimezone, router, t]);

  return null;
}
