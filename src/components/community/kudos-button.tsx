"use client";

import { useState, useTransition } from "react";
import { Heart } from "lucide-react";
import { toast } from "sonner";
import { togglePostKudos } from "@/actions/posts";
import { toggleKudos } from "@/actions/social";
import { useT } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";

/** The one reaction in the app: a heart on someone's session or journal post. */
export function KudosButton({
  sessionId,
  kind = "session",
  initialCount,
  initialGiven,
  disabled = false,
}: {
  /** The session's id, or the post's when kind is "post". */
  sessionId: string;
  kind?: "session" | "post";
  initialCount: number;
  initialGiven: boolean;
  /** Your own sessions and posts can't be hearted; the count still shows. */
  disabled?: boolean;
}) {
  const t = useT();
  const [given, setGiven] = useState(initialGiven);
  const [count, setCount] = useState(initialCount);
  const [pending, startTransition] = useTransition();

  function toggle() {
    const next = !given;
    setGiven(next);
    setCount((c) => c + (next ? 1 : -1));
    startTransition(async () => {
      const res = await (kind === "post" ? togglePostKudos : toggleKudos)(sessionId);
      if (!res.ok) {
        setGiven(!next);
        setCount((c) => c + (next ? -1 : 1));
        toast.error(t(res.error));
      }
    });
  }

  if (disabled) {
    return (
      <span className="-my-0.5 inline-flex items-center gap-1 px-1.5 py-0.5 text-xs text-muted-foreground" title={t("Kudos received")}>
        <Heart className={cn("size-3.5", count > 0 && "fill-rose-500/70 text-rose-500/70")} />
        {count > 0 && <span className="tabular-nums">{count}</span>}
      </span>
    );
  }

  return (
    <button
      type="button"
      onClick={toggle}
      disabled={pending}
      aria-pressed={given}
      aria-label={given ? t("Remove kudos") : t("Give kudos")}
      className={cn(
        "-my-0.5 inline-flex items-center gap-1 rounded-sm px-1.5 py-0.5 text-xs transition-colors hover:bg-muted",
        given ? "text-rose-500" : "text-muted-foreground",
      )}
    >
      <Heart className={cn("size-3.5 transition-transform", given && "scale-110 fill-rose-500")} />
      {count > 0 && <span className="tabular-nums">{count}</span>}
    </button>
  );
}
