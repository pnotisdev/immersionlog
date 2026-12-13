import Link from "next/link";
import { Suspense } from "react";
import { ArrowLeft } from "lucide-react";
import { AuthVisual } from "@/components/auth/auth-visual";
import { Mascot } from "@/components/layout/mascot";
import { Wordmark } from "@/components/layout/mark";
import { ThemeToggle } from "@/components/marketing/theme-toggle";

export default function AuthLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="grid min-h-svh bg-background lg:grid-cols-2">
      <div className="flex flex-col px-5 sm:px-10">
        <header className="flex h-16 shrink-0 items-center justify-between gap-4">
          <Link href="/" aria-label="immersionlog home">
            <Wordmark markSize={16} textClassName="text-[16px] font-semibold" />
          </Link>
          <div className="flex items-center gap-2">
            <ThemeToggle />
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
            >
              <ArrowLeft className="size-3.5" aria-hidden />
              Home
            </Link>
          </div>
        </header>

        <div className="flex flex-1 items-center justify-center py-10">
          <div className="w-full max-w-[380px]">
            {/* On large screens the cat sits on the activity card in the right-hand panel instead. */}
            <Mascot size={80} className="mb-6 lg:hidden" />
            {children}
          </div>
        </div>

        <footer className="flex h-12 shrink-0 items-center justify-center gap-4 text-xs text-dim">
          <Link href="/guide" className="transition-colors hover:text-foreground">
            Guide
          </Link>
          <Link href="/terms" className="transition-colors hover:text-foreground">
            Terms
          </Link>
          <Link href="/privacy" className="transition-colors hover:text-foreground">
            Privacy
          </Link>
        </footer>
      </div>

      {/* The panel reads live community numbers; the form must never wait on them. */}
      <Suspense fallback={<div className="hidden border-l border-border bg-surface-2/60 lg:block" />}>
        <AuthVisual />
      </Suspense>
    </div>
  );
}
