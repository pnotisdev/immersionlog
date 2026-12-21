import type { Metadata } from "next";
import { cookies } from "next/headers";
import { requireUser } from "@/lib/session";
import { AppShell } from "@/components/layout/app-shell";
import { TimezoneSync } from "@/components/auth/timezone-sync";
import { nsfwModeOf } from "@/lib/nsfw";
import { AdultCoversPref } from "@/components/media/adult-covers-pref";
import { countExtensionKeys } from "@/lib/extension-keys";
import { EXTENSION_BANNER_COOKIE } from "@/lib/extension-banner";
import { ExtensionBanner } from "@/components/layout/extension-banner";

// Signed-in app pages: redirected for anonymous visitors (src/proxy.ts); never indexed.
export const metadata: Metadata = { robots: { index: false, follow: false } };

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const user = await requireUser();
  const navUser = { id: user.id, name: user.name, email: user.email, image: user.image ?? null, username: user.username ?? null };
  const nsfwMode = nsfwModeOf(user);
  // Most members don't know the extension exists; once connected or dismissed it stays away.
  const showBanner = (await cookies()).get(EXTENSION_BANNER_COOKIE)?.value !== "hidden" && (await countExtensionKeys(user.id)) === 0;
  return (
    <>
      <AdultCoversPref mode={nsfwMode} />
      <AppShell user={navUser} nsfwMode={nsfwMode} banner={showBanner ? <ExtensionBanner /> : null}>
        {/* Inside the shell, which carries the interface language. */}
        <TimezoneSync currentTimezone={user.timezone ?? "UTC"} />
        {children}
      </AppShell>
    </>
  );
}
