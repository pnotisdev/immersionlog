"use client";

import Link from "next/link";
import { Menu } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

const LINKS = [
  { href: "/guide", label: "Learning guide" },
  { href: "/grammar-guide", label: "Grammar course" },
  { href: "/grammar/n5", label: "JLPT grammar" },
  { href: "/titles", label: "Japanese titles" },
  { href: "/tools", label: "Practice tools" },
];

/** Compact hamburger menu for logged-out visitors on screens narrower than md. */
export function PublicMobileNav() {
  return (
    <div className="md:hidden">
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <button
              type="button"
              aria-label="Open menu"
              className="inline-flex size-9 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            />
          }
        >
          <Menu className="size-4" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-52">
          {LINKS.map((l) => (
            <DropdownMenuItem key={l.href} render={<Link href={l.href} />}>
              {l.label}
            </DropdownMenuItem>
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuItem render={<Link href="/login" />}>Sign in</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
