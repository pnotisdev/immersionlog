"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Search, X } from "lucide-react";
import type { MediaType } from "@/db/schema";
import { Poster } from "@/components/media/poster";
import { Input } from "@/components/ui/input";

export interface CatalogTitleGroup {
  type: MediaType;
  label: string;
  items: {
    id: string;
    href: string;
    title: string;
    titleNative: string | null;
    coverUrl: string | null;
    summaryLine: string;
  }[];
}

export function TitleCatalogFilter({ groups }: { groups: CatalogTitleGroup[] }) {
  const sp = useSearchParams();
  const router = useRouter();
  const initialQ = sp.get("q") ?? "";
  const initialType = sp.get("type") ?? "";
  const [q, setQ] = useState(initialQ);
  const [selectedType, setSelectedType] = useState(initialType);

  useEffect(() => {
    setQ(sp.get("q") ?? "");
    setSelectedType(sp.get("type") ?? "");
  }, [sp]);

  function syncUrl(nextQ: string, nextType: string) {
    const params = new URLSearchParams();
    if (nextQ.trim()) params.set("q", nextQ.trim());
    if (nextType) params.set("type", nextType);
    const qs = params.toString();
    router.replace(qs ? `/titles?${qs}` : "/titles", { scroll: false });
  }

  const needle = q.trim().toLowerCase();
  const visibleGroups = groups
    .filter((g) => !selectedType || g.type === selectedType)
    .map((g) => ({
      ...g,
      items: needle
        ? g.items.filter(
            (item) =>
              item.title.toLowerCase().includes(needle) ||
              (item.titleNative?.toLowerCase().includes(needle) ?? false),
          )
        : g.items,
    }))
    .filter((g) => g.items.length > 0);

  return (
    <div className="grid gap-8">
      <div className="grid gap-3">
        <div className="relative max-w-md">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            aria-label="Filter Japanese titles"
            placeholder="Filter titles (English or 日本語)…"
            value={q}
            onChange={(e) => {
              const v = e.target.value;
              setQ(v);
              syncUrl(v, selectedType);
            }}
            className="pr-8 pl-9"
          />
          {q && (
            <button
              type="button"
              aria-label="Clear filter"
              onClick={() => {
                setQ("");
                syncUrl("", selectedType);
              }}
              className="absolute top-1/2 right-2.5 -translate-y-1/2 text-muted-foreground hover:text-foreground"
            >
              <X className="size-3.5" />
            </button>
          )}
        </div>

        {groups.length > 1 && (
          <nav aria-label="Filter by medium" className="flex flex-wrap gap-2 text-xs">
            <button
              type="button"
              onClick={() => {
                setSelectedType("");
                syncUrl(q, "");
              }}
              className={`rounded-full border px-3 py-1 transition-colors ${
                selectedType === ""
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border text-muted-foreground hover:text-foreground"
              }`}
            >
              All ({groups.reduce((sum, g) => sum + g.items.length, 0)})
            </button>
            {groups.map((g) => (
              <button
                key={g.type}
                type="button"
                onClick={() => {
                  const next = selectedType === g.type ? "" : g.type;
                  setSelectedType(next);
                  syncUrl(q, next);
                }}
                className={`rounded-full border px-3 py-1 transition-colors ${
                  selectedType === g.type
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border text-muted-foreground hover:text-foreground"
                }`}
              >
                {g.label} ({g.items.length})
              </button>
            ))}
          </nav>
        )}
      </div>

      {visibleGroups.length === 0 && (
        <p className="text-sm text-muted-foreground">
          No tracked titles match &ldquo;{q}&rdquo;. Try another spelling or sign in to add it from AniList, Syosetu, VNDB, TMDB, or MAL.
        </p>
      )}

      {visibleGroups.map((g) => (
        <section key={g.type} id={g.type} className="scroll-mt-20">
          <h2 className="text-h2 font-semibold">{g.label}</h2>
          <ul className="mt-4 grid grid-cols-3 gap-x-4 gap-y-6 sm:grid-cols-4 md:grid-cols-6">
            {g.items.map((t) => (
              <li key={t.id}>
                <Link href={t.href} className="group grid gap-1.5">
                  <Poster src={t.coverUrl} title={t.title} type={g.type} sizes="160px" />
                  <span className="line-clamp-2 text-sm font-medium group-hover:text-primary">{t.title}</span>
                  {t.summaryLine && <span className="text-micro text-dim">{t.summaryLine}</span>}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
