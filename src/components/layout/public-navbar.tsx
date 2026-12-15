"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import { Wordmark } from "@/components/layout/mark";
import { PublicMobileNav } from "@/components/layout/public-mobile-nav";
import { ThemeToggle } from "@/components/marketing/theme-toggle";

const NAV_LINKS = [
  { href: "/titles", label: "Titles" },
  { href: "/guide", label: "Guide" },
  { href: "/grammar-guide", label: "Grammar" },
  { href: "/tools", label: "Tools" },
] as const;

/**
 * Floating pill navigation bar used across all logged-out public pages (/, /titles,
 * /guide, /grammar-guide, /tools, /u/[username], /terms, /privacy).
 */
export function PublicNavbar({ className }: { className?: string }) {
  const pathname = usePathname();

  return (
    <header className={cn("pointer-events-none sticky top-3 z-40 px-4 sm:px-6", className)}>
      <div className="pointer-events-auto mx-auto flex h-12 max-w-[1040px] items-center justify-between gap-2 rounded-full border border-line-strong/75 bg-surface/85 pr-2 pl-4 shadow-lg shadow-black/10 backdrop-blur-xl dark:bg-surface/80 dark:shadow-black/40">
        <Link href="/" className="shrink-0" aria-label="immersionlog home">
          <Wordmark markSize={16} textClassName="text-[15px] font-semibold" />
        </Link>

        <nav aria-label="Public navigation" className="hidden items-center gap-0.5 md:flex">
          {NAV_LINKS.map((item) => {
            const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "rounded-full px-3.5 py-1.5 text-[13px] transition-colors",
                  active
                    ? "bg-accent font-medium text-accent-foreground"
                    : "text-muted-foreground hover:bg-foreground/[0.06] hover:text-foreground",
                )}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="flex items-center gap-1">
          <PublicMobileNav />
          <ThemeToggle />
          <Link
            href="/login"
            className="hidden h-8 items-center rounded-full px-3 text-[13px] whitespace-nowrap text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-foreground sm:inline-flex"
          >
            Sign in
          </Link>
          <Link
            href="/signup"
            className="inline-flex h-8 items-center rounded-full bg-primary px-4 text-[13px] font-medium whitespace-nowrap text-primary-foreground transition-colors hover:bg-accent-hover"
          >
            Start logging
          </Link>
        </div>
      </div>
    </header>
  );
}
