import type { Metadata } from "next";
import { requireUser } from "@/lib/session";
import { AppShell } from "@/components/layout/app-shell";
import { TimezoneSync } from "@/components/auth/timezone-sync";
import { nsfwModeOf } from "@/lib/nsfw";
import { AdultCoversPref } from "@/components/media/adult-covers-pref";

// Signed-in app pages: redirected for anonymous visitors (src/proxy.ts); never indexed.
export const metadata: Metadata = { robots: { index: false, follow: false } };

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const user = await requireUser();
  const navUser = { id: user.id, name: user.name, email: user.email, image: user.image ?? null, username: user.username ?? null };
  const nsfwMode = nsfwModeOf(user);
  return (
    <>
      <AdultCoversPref mode={nsfwMode} />
      <AppShell user={navUser} nsfwMode={nsfwMode}>
        {/* Inside the shell, which carries the interface language. */}
        <TimezoneSync currentTimezone={user.timezone ?? "UTC"} />
        {children}
      </AppShell>
    </>
  );
}
