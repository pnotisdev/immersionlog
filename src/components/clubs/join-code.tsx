"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Copy, Link2, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { rotateJoinCode } from "@/actions/clubs";
import { Button } from "@/components/ui/button";

/** Owner-only: show, copy code or invite link, and rotate the club's join code. */
export function JoinCode({ clubId, code }: { clubId: string; code: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [shown, setShown] = useState(false);

  async function copyCode() {
    try {
      await navigator.clipboard.writeText(code);
      toast.success("Code copied");
    } catch {
      toast.error("Could not copy");
    }
  }

  async function copyInviteLink() {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/clubs/join/${code}`);
      toast.success("Invite link copied");
    } catch {
      toast.error("Could not copy");
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2 rounded-md border p-2 text-sm">
      <span className="text-xs text-muted-foreground">Join code</span>
      <button type="button" className="font-mono tracking-widest" onClick={() => setShown((s) => !s)} title={shown ? "Hide" : "Show"}>
        {shown ? code : "••••••••"}
      </button>
      <Button size="icon-xs" variant="ghost" aria-label="Copy code" onClick={copyCode}>
        <Copy />
      </Button>
      <Button size="xs" variant="outline" onClick={copyInviteLink} className="ml-1">
        <Link2 className="size-3" /> Copy invite link
      </Button>
      <Button
        size="icon-xs"
        variant="ghost"
        aria-label="Generate a new code"
        disabled={pending}
        onClick={() => {
          if (!confirm("Generate a new code? The old one stops working.")) return;
          startTransition(async () => {
            const res = await rotateJoinCode(clubId);
            if (!res.ok) toast.error(res.error);
            else {
              toast.success("New code generated");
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
