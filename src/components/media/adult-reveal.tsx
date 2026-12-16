"use client";

import { useState, type ReactNode } from "react";
import { Eye, EyeOff } from "lucide-react";
import { useT } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";

/**
 * Wraps a picture that may be blurred as explicit, with a button that shows it. The button
 * only exists for members who chose "blur explicit covers": with 18+ titles hidden there is
 * nothing to opt into, and with everything shown nothing is blurred. Must not sit inside
 * another button or link; put the cover's own link next to it instead.
 */
export function AdultReveal({ active, children, className }: { active: boolean; children: ReactNode; className?: string }) {
  const t = useT();
  const [shown, setShown] = useState(false);
  if (!active) return <div className={className}>{children}</div>;
  const Icon = shown ? EyeOff : Eye;
  return (
    <div className={cn("relative", className)} data-adult-covers={shown ? "show" : undefined}>
      {children}
      <button
        type="button"
        onClick={() => setShown((s) => !s)}
        aria-pressed={shown}
        aria-label={shown ? t("Blur this picture") : t("Show this picture")}
        className="absolute right-1.5 bottom-1.5 z-10 hidden size-7 items-center justify-center rounded-full bg-background/90 text-foreground shadow-sm outline-none hover:bg-background focus-visible:ring-2 focus-visible:ring-ring [[data-nsfw-mode=blur]_&]:flex"
      >
        <Icon className="size-4" />
      </button>
    </div>
  );
}
