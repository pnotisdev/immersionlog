"use client";

import { useRouter } from "next/navigation";
import { useTransition, type FormEvent } from "react";
import { LayoutGrid, List, Loader2, Search } from "lucide-react";
import { cn } from "@/lib/utils";

const CONTROL = "h-8 rounded-sm border border-input bg-card px-2 text-sm outline-none focus-visible:border-ring";

interface SelectSpec {
  param: string;
  label: string;
  value: string;
  options: [string, string][];
}

/** Search box and selects that write to the URL; the page stays a server render. */
export function UrlControls({ path, params, placeholder, selects, view }: { path: string; params: Record<string, string>; placeholder: string; selects: SelectSpec[]; view?: "list" | "grid" }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  function go(patch: Record<string, string>) {
    const next = new URLSearchParams(Object.entries({ ...params, page: "", ...patch }).filter(([, v]) => v));
    startTransition(() => router.push(`${path}${next.size ? `?${next}` : ""}`, { scroll: false }));
  }
  function search(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    go({ q: String(new FormData(e.currentTarget).get("q") ?? "").trim() });
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <form onSubmit={search} role="search" className="relative w-full sm:w-56">
        {pending ? (
          <Loader2 className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 animate-spin text-muted-foreground" />
        ) : (
          <Search className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
        )}
        <input key={params.q} name="q" defaultValue={params.q} placeholder={placeholder} aria-label={placeholder} className={cn(CONTROL, "w-full pl-8")} />
      </form>
      {selects.map((s) => (
        <select key={s.param} value={s.value} onChange={(e) => go({ [s.param]: e.target.value })} aria-label={s.label} className={CONTROL}>
          {s.options.map(([v, text]) => (
            <option key={v} value={v}>
              {text}
            </option>
          ))}
        </select>
      ))}
      {view && (
        <div role="group" aria-label="View" className="ml-auto flex rounded-sm border border-input">
          {(["list", "grid"] as const).map((v) => (
            <button
              key={v}
              type="button"
              onClick={() => go({ view: v === "list" ? "" : v })}
              aria-pressed={view === v}
              aria-label={v === "list" ? "List view" : "Grid view"}
              className={cn("flex size-8 items-center justify-center outline-none focus-visible:ring-2 focus-visible:ring-ring", view === v ? "bg-accent text-accent-foreground" : "text-muted-foreground hover:text-foreground")}
            >
              {v === "list" ? <List className="size-4" /> : <LayoutGrid className="size-4" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
