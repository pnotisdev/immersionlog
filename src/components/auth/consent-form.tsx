"use client";

import { useTransition } from "react";
import { toast } from "sonner";
import { decideAuthorizationAction } from "@/actions/oauth";
import { Button } from "@/components/ui/button";

/** Allow / Deny on the OAuth consent screen. The action re-validates everything and says where to go next. */
export function ConsentForm({ params }: { params: Record<string, string> }) {
  const [pending, startTransition] = useTransition();

  function decide(allow: boolean) {
    startTransition(async () => {
      const res = await decideAuthorizationAction(params, allow);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      window.location.assign(res.data.url);
    });
  }

  return (
    <div className="flex gap-2">
      <Button className="flex-1" onClick={() => decide(true)} disabled={pending}>
        Allow access
      </Button>
      <Button variant="outline" onClick={() => decide(false)} disabled={pending}>
        Deny
      </Button>
    </div>
  );
}
