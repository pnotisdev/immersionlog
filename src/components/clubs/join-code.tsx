"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Copy, Link2, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { rotateJoinCode } from "@/actions/clubs";
import { useT } from "@/lib/i18n/client";
import { Button } from "@/components/ui/button";

/** Owner-only: show, copy code or invite link, and rotate the club's join code. */
export function JoinCode({ clubId, code }: { clubId: string; code: string }) {
  const t = useT();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [shown, setShown] = useState(false);

  async function copyCode() {
    try {
      await navigator.clipboard.writeText(code);
      toast.success(t("Code copied"));
    } catch {
      toast.error(t("Could not copy"));
    }
  }

  async function copyInviteLink() {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/clubs/join/${code}`);
      toast.success(t("Invite link copied"));
    } catch {
      toast.error(t("Could not copy"));
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2 rounded-md border p-2 text-sm">
      <span className="text-xs text-muted-foreground">{t("Join code")}</span>
      <button type="button" className="font-mono tracking-widest" onClick={() => setShown((s) => !s)} title={shown ? t("Hide") : t("Show")}>
        {shown ? code : "••••••••"}
      </button>
      <Button size="icon-xs" variant="ghost" aria-label={t("Copy code")} onClick={copyCode}>
        <Copy />
      </Button>
      <Button size="xs" variant="outline" onClick={copyInviteLink} className="ml-1">
        <Link2 className="size-3" /> {t("Copy invite link")}
      </Button>
      <Button
        size="icon-xs"
        variant="ghost"
        aria-label={t("Generate a new code")}
        disabled={pending}
        onClick={() => {
          if (!confirm(t("Generate a new code? The old one stops working."))) return;
          startTransition(async () => {
            const res = await rotateJoinCode(clubId);
            if (!res.ok) toast.error(t(res.error));
            else {
              toast.success(t("New code generated"));
              router.refresh();
            }
          });
        }}
      >
        <RefreshCw />
      </Button>
    </div>
  );
}
