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
 * Sticky public navigation bar used across all logged-out public pages (/, /titles,
 * /guide, /grammar-guide, /tools, /u/[username], /terms, /privacy).
 */
export function PublicNavbar({ className }: { className?: string }) {
  const pathname = usePathname();

  return (
    <header className={cn("sticky top-0 z-40 h-14 border-b border-border bg-background/95 backdrop-blur-sm", className)}>
      <div className="mx-auto flex h-full max-w-[1140px] items-center justify-between gap-2 px-5 sm:px-8">
        <Link href="/" className="shrink-0" aria-label="immersionlog home">
          <Wordmark markSize={16} textClassName="text-[15px] font-semibold" />
        </Link>

        <nav aria-label="Public navigation" className="hidden items-center gap-1 md:flex">
          {NAV_LINKS.map((item) => {
            const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "rounded-md px-3 py-1.5 text-[13px] transition-colors",
                  active
                    ? "bg-accent font-medium text-accent-foreground"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="flex items-center gap-1.5">
          <PublicMobileNav />
          <ThemeToggle />
          <Link
            href="/login"
            className="hidden h-8 items-center rounded-md px-3 text-[13px] whitespace-nowrap text-muted-foreground transition-colors hover:bg-muted hover:text-foreground sm:inline-flex"
          >
            Sign in
          </Link>
          <Link
            href="/signup"
            className="inline-flex h-8 items-center rounded-md bg-primary px-3.5 text-[13px] font-medium whitespace-nowrap text-primary-foreground transition-colors hover:bg-accent-hover"
          >
            Start logging
          </Link>
        </div>
      </div>
    </header>
  );
}
