"use client";

import { useState, type ReactNode } from "react";
import { useT } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";
import { Rail } from "./scroll-rail";

const STEPS = { easier: "Easier", similar: "About the same", harder: "A step up" } as const;
type Step = keyof typeof STEPS;

/** Where to go after this title: the same kind of thing, easier, alike or a little harder. */
export function SteppingStones({ groups }: { groups: Record<Step, ReactNode[]> }) {
  const t = useT();
  const available = (Object.keys(STEPS) as Step[]).filter((s) => groups[s].length > 0);
  const [picked, setPicked] = useState<Step>("harder");
  if (!available.length) return null;
  const step = available.includes(picked) ? picked : available[available.length - 1];
  return (
    <Rail
      key={step}
      title={t("Next stepping stones")}
      description={t("Titles that share the most with this one, by Jiten.moe difficulty.")}
      action={
        <div role="group" aria-label={t("Difficulty")} className="flex gap-3 text-xs">
          {available.map((s) => (
            <button
              key={s}
              type="button"
              aria-pressed={s === step}
              onClick={() => setPicked(s)}
              className={cn("rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring", s === step ? "font-medium text-foreground" : "text-muted-foreground hover:text-foreground")}
            >
              {t(STEPS[s])}
            </button>
          ))}
        </div>
      }
    >
      {groups[step]}
    </Rail>
  );
}
