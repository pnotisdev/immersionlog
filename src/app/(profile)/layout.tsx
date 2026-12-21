import { getSession } from "@/lib/session";
import { nsfwModeOf } from "@/lib/nsfw";
import { AdultCoversPref } from "@/components/media/adult-covers-pref";
import { Footer } from "@/components/layout/footer";
import { AppShell } from "@/components/layout/app-shell";
import { PublicNavbar } from "@/components/layout/public-navbar";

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
  const nsfwMode = nsfwModeOf(user);
  const navUser = user ? { id: user.id, name: user.name, email: user.email, image: user.image ?? null, username: user.username ?? null } : null;

  // A member gets the real app chrome; a visitor gets a slim public header.
  if (navUser) {
    return (
      <>
        <AdultCoversPref mode={nsfwMode} />
        <AppShell user={navUser} nsfwMode={nsfwMode}>
          {children}
        </AppShell>
      </>
    );
  }

  return (
    <>
      <PublicNavbar />
      <AdultCoversPref mode={nsfwMode} />
      {/* The header's and footer's column (public-navbar.tsx), so a page starts under the wordmark. */}
      <main className="mx-auto w-full max-w-[1140px] flex-1 px-4 pt-8 pb-10 sm:px-8">
        {children}
      </main>
      <Footer variant="marketing" homeHref="/" />
    </>
  );
}
