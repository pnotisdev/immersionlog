"use client";

import Link from "next/link";
import { useState } from "react";
import { X } from "lucide-react";
import { toast } from "sonner";
import { deleteSavedFilter } from "@/actions/discover";
import { useT } from "@/lib/i18n/client";
import { MEDIUM_LABELS } from "@/lib/discover-filters";
import type { SavedFilter } from "@/lib/discover-queries";

export function SavedFilters({ filters }: { filters: SavedFilter[] }) {
  const t = useT();
  const [gone, setGone] = useState<string[]>([]);
  const shown = filters.filter((f) => !gone.includes(f.id));
  if (!shown.length) return null;

  async function remove(f: SavedFilter) {
    setGone((g) => [...g, f.id]);
    const res = await deleteSavedFilter(f.id).catch(() => null);
    if (!res?.ok) {
      setGone((g) => g.filter((id) => id !== f.id));
      toast.error(t("Could not delete that filter"));
    }
  }

  return (
    <section aria-label={t("Saved filters")} className="flex flex-wrap items-center gap-1.5">
      <h2 className="mr-1 text-meta text-dim">{t("Saved filters")}</h2>
      {shown.map((f) => (
        <span key={f.id} className="inline-flex items-center rounded-sm border border-border text-xs">
          <Link href={`/discover/${f.medium}${f.query ? `?${f.query}` : ""}`} className="px-2.5 py-1 hover:text-primary">
            {f.name} <span className="text-muted-foreground">· {t(MEDIUM_LABELS[f.medium])}</span>
          </Link>
          <button type="button" onClick={() => remove(f)} aria-label={t("Delete saved filter {name}", { name: f.name })} className="px-1.5 py-1 text-muted-foreground hover:text-destructive">
            <X className="size-3" />
          </button>
        </span>
      ))}
    </section>
  );
}
