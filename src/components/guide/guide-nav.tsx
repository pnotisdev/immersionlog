"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronDown } from "lucide-react";
import { GUIDE_CHAPTERS, guidePath } from "@/lib/guide";
import { TOOLS } from "@/lib/tools";
import { cn } from "@/lib/utils";

/**
 * Table of contents for /guide plus quick links to practice tools.
 * When the guide is a single page, section anchors render directly.
 */
export function GuideNav({ variant }: { variant: "sidebar" | "mobile" }) {
  const pathname = usePathname();
  const current = GUIDE_CHAPTERS.find((c) => guidePath(c.slug) === pathname) ?? GUIDE_CHAPTERS[0];
  const singlePage = GUIDE_CHAPTERS.length === 1;

  const list = singlePage ? (
    <ol className="grid gap-0.5 text-sm">
      {current.sections.map((s, i) => (
        <li key={s.id}>
          <a
            href={`#${s.id}`}
            className="flex gap-2.5 rounded-sm px-2 py-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <span className="w-4 shrink-0 text-right tabular-nums text-dim">{i + 1}</span>
            <span>{s.label}</span>
          </a>
        </li>
      ))}
    </ol>
  ) : (
    <ol className="grid gap-0.5 text-sm">
      {GUIDE_CHAPTERS.map((c, i) => {
        const active = c === current;
        return (
          <li key={c.slug}>
            <Link
              href={guidePath(c.slug)}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex gap-2.5 rounded-sm px-2 py-1.5 transition-colors",
                active ? "bg-accent-tint font-medium text-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              <span className="w-4 shrink-0 text-right tabular-nums text-dim">{i === 0 ? "·" : i}</span>
              <span>{c.nav}</span>
            </Link>
            {active && variant === "sidebar" && c.sections.length > 0 && (
              <ol className="my-1 ml-[1.625rem] grid gap-0.5 border-l border-border">
                {c.sections.map((s) => (
                  <li key={s.id}>
                    <a
                      href={`#${s.id}`}
                      className="-ml-px block border-l border-transparent py-0.5 pl-3 text-[0.8125rem] text-muted-foreground hover:border-foreground hover:text-foreground"
                    >
                      {s.label}
                    </a>
                  </li>
                ))}
              </ol>
            )}
          </li>
        );
      })}
    </ol>
  );

  const practice = (
    <ul className="grid gap-0.5 text-sm">
      {TOOLS.map((t) => (
        <li key={t.href}>
          <Link
            href={t.href}
            className="flex gap-2.5 rounded-sm px-2 py-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <span className="w-4 shrink-0" />
            <span>{t.short}</span>
          </Link>
        </li>
      ))}
    </ul>
  );

  if (variant === "mobile") {
    return (
      <details className="group rounded-lg border border-border bg-surface lg:hidden">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-sm [&::-webkit-details-marker]:hidden">
          <span>
            <span className="text-dim">Guide · </span>
            <span className="font-medium">Contents</span>
          </span>
          <ChevronDown className="size-4 text-dim transition-transform group-open:rotate-180" />
        </summary>
        <div className="border-t border-border px-2 py-2">
          {list}
          <p className="section-label mt-3 mb-1 px-2">Practice</p>
          {practice}
        </div>
      </details>
    );
  }

  return (
    <nav aria-label="Guide contents" className="sticky top-24 max-h-[calc(100vh-7rem)] overflow-y-auto pb-6">
      <p className="section-label mb-3 px-2">On this page</p>
      {list}
      <p className="section-label mt-6 mb-2 px-2">Practice</p>
      {practice}
    </nav>
  );
}
