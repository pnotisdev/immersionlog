import type { Metadata } from "next";
import { requireUser } from "@/lib/session";
import { AppShell } from "@/components/layout/app-shell";
import { TimezoneSync } from "@/components/auth/timezone-sync";
import { AdultCoversPref } from "@/components/media/adult-covers-pref";

// Signed-in app pages: redirected for anonymous visitors (src/proxy.ts); never indexed.
export const metadata: Metadata = { robots: { index: false, follow: false } };

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const user = await requireUser();
  const navUser = { id: user.id, name: user.name, email: user.email, image: user.image ?? null, username: user.username ?? null };
  const showAdult = user.showAdultCovers === true;
  return (
    <>
      <AdultCoversPref show={showAdult} />
      <TimezoneSync currentTimezone={user.timezone ?? "UTC"} />
      <AppShell user={navUser} showAdult={showAdult}>
        {children}
      </AppShell>
    </>
  );
}
