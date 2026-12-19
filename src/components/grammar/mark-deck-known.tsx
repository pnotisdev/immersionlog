"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { toast } from "sonner";
import { markPointsKnown } from "@/actions/grammar";

/** For a level studied elsewhere: every point not yet in the reviews goes straight to known. */
export function MarkDeckKnown({ deckId, level, remaining }: { deckId: string; level: string; remaining: number }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  function mark() {
    if (!confirm(`Mark the ${remaining} ${level} point${remaining === 1 ? "" : "s"} you haven't learned here as known? They skip lessons and reviews. Points already in your reviews keep their place.`)) return;
    startTransition(async () => {
      const res = await markPointsKnown({ deckId });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(`Marked ${res.data.marked} point${res.data.marked === 1 ? "" : "s"} as known`);
      router.refresh();
    });
  }

  return (
    <button type="button" onClick={mark} disabled={pending} className="text-muted-foreground hover:text-foreground hover:underline disabled:opacity-50">
      Already know {level}? Mark the rest as known
    </button>
  );
}
