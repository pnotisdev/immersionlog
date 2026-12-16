"use client";

import { ChevronDown } from "lucide-react";
import { MEDIA_TYPES, type MediaType } from "@/db/schema";
import { typeColor } from "@/lib/categories";
import { useT } from "@/lib/i18n/client";
import { MEDIA_TYPE_META } from "@/lib/media";
import { cn } from "@/lib/utils";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

/** Every type a new entry can be, "Other" offered as its reading and listening halves. */
const CHOOSABLE: MediaType[] = MEDIA_TYPES.filter((t) => t !== "other");
const GROUPS: { label: string; types: MediaType[] }[] = [
  { label: "Watching & listening", types: CHOOSABLE.filter((t) => MEDIA_TYPE_META[t].group === "listening") },
  { label: "Reading", types: CHOOSABLE.filter((t) => MEDIA_TYPE_META[t].group === "reading") },
  { label: "Other", types: CHOOSABLE.filter((t) => MEDIA_TYPE_META[t].group === "other") },
];

export function TypeDot({ type, className }: { type: MediaType; className?: string }) {
  return <span aria-hidden className={cn("inline-block size-2 shrink-0 rounded-full", className)} style={{ background: typeColor(type) }} />;
}

/** The entry bar's type chip: a coloured dot and the type, opening a grouped list. */
export function TypeMenu({
  value,
  onChange,
  disabled,
  className,
}: {
  value: MediaType;
  onChange: (t: MediaType) => void;
  /** Locked while a library item is picked: the item decides its own type. */
  disabled?: boolean;
  className?: string;
}) {
  const t = useT();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        disabled={disabled}
        render={
          <button
            type="button"
            aria-label={t("Type: {type}", { type: t(MEDIA_TYPE_META[value].label) })}
            className={cn(
              "inline-flex h-9 shrink-0 items-center gap-2 rounded-md px-2.5 text-sm whitespace-nowrap transition-colors hover:bg-muted disabled:pointer-events-none aria-expanded:bg-muted",
              className,
            )}
          />
        }
      >
        <TypeDot type={value} />
        <span className="max-w-[9rem] truncate">{t(MEDIA_TYPE_META[value].label)}</span>
        {!disabled && <ChevronDown className="size-3.5 text-muted-foreground" />}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuRadioGroup value={value} onValueChange={(v) => onChange(v as MediaType)}>
          {GROUPS.map((g) => (
            <DropdownMenuGroup key={g.label}>
              <DropdownMenuLabel>{t(g.label)}</DropdownMenuLabel>
              {g.types.map((type) => (
                <DropdownMenuRadioItem key={type} value={type}>
                  <TypeDot type={type} />
                  {t(MEDIA_TYPE_META[type].label)}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuGroup>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
