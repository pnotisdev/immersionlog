"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { toast } from "sonner";
import { authClient } from "@/lib/auth-client";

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
          toast.success(`Timezone set to ${targetTz}`, {
            description: "You can change this any time in Settings.",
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

    toast("Your timezone is set to UTC", {
      description: `Switch to ${browserTz} so daily streaks line up with your local day?`,
      duration: 12_000,
      action: {
        label: "Switch",
        onClick: () => {
          void authClient.updateUser({ timezone: browserTz }).then((res) => {
            if (res?.error) {
              toast.error(res.error.message ?? "Could not update timezone");
              return;
            }
            toast.success(`Timezone updated to ${browserTz}`);
            router.refresh();
          });
        },
      },
    });
  }, [currentTimezone, router]);

  return null;
}
