import Link from "next/link";
import { getSession } from "@/lib/session";
import { AdultCoversPref } from "@/components/media/adult-covers-pref";
import { Footer } from "@/components/layout/footer";
import { Wordmark } from "@/components/layout/mark";
import { PublicMobileNav } from "@/components/layout/public-mobile-nav";
import { AppShell } from "@/components/layout/app-shell";
import { ThemeToggle } from "@/components/marketing/theme-toggle";

/**
 * Chrome for the public pages (/u/[username], /titles, /tools) — the parts a logged-out visitor can open
 * (see src/app/(app)/layout.tsx's requireUser() for why everything else can't: a
 * profile link is meant to work when dropped in Discord/Reddit/X by someone who has
 * never signed up). getSession() (no redirect) instead of requireUser(), and the real
 * app chrome only appears when there's actually a session to show it for.
 */
export default async function ProfileLayout({ children }: LayoutProps<"/">) {
  const session = await getSession();
  const user = session?.user;
  const showAdult = user?.showAdultCovers === true;
  const navUser = user ? { id: user.id, name: user.name, email: user.email, image: user.image ?? null, username: user.username ?? null } : null;

  // A member gets the real app chrome; a visitor gets a slim public header.
  if (navUser) {
    return (
      <>
        <AdultCoversPref show={showAdult} />
        <AppShell user={navUser} showAdult={showAdult}>
          {children}
        </AppShell>
      </>
    );
  }

  return (
    <>
      <header className="sticky top-0 z-40 border-b border-border/70 bg-background/85 backdrop-blur-md">
          <div className="mx-auto flex h-16 max-w-[1200px] items-center px-4">
            <Link href="/">
              <Wordmark markSize={18} textClassName="text-lg font-semibold" />
            </Link>
            <nav className="ml-6 hidden items-center gap-5 text-sm text-muted-foreground md:flex">
              <Link href="/guide" className="transition-colors hover:text-foreground">
                Guide
              </Link>
              <Link href="/grammar-guide" className="transition-colors hover:text-foreground">
                Grammar
              </Link>
              <Link href="/titles" className="transition-colors hover:text-foreground">
                Titles
              </Link>
              <Link href="/tools" className="transition-colors hover:text-foreground">
                Tools
              </Link>
            </nav>
            <div className="ml-auto flex items-center gap-1 sm:gap-2">
              <PublicMobileNav />
              <ThemeToggle />
              <Link
                href="/login"
                className="hidden h-10 items-center rounded-sm px-3 text-sm whitespace-nowrap text-muted-foreground transition-colors hover:text-foreground sm:inline-flex sm:px-4"
              >
                Sign in
              </Link>
              <Link
                href="/signup"
                className="inline-flex h-10 items-center rounded-sm bg-primary px-3.5 text-sm font-semibold whitespace-nowrap text-primary-foreground transition-colors hover:bg-accent-hover sm:px-5"
              >
                Create account
              </Link>
            </div>
          </div>
      </header>
      <AdultCoversPref show={showAdult} />
      <main className="mx-auto w-full max-w-[1200px] flex-1 px-4 pt-8 pb-10" data-adult-covers={showAdult ? "show" : undefined}>
        {children}
      </main>
      <Footer homeHref="/" />
    </>
  );
}
