import type { ReactNode } from "react";
import { getNotifications } from "@/lib/notification-queries";
import { I18nProvider } from "@/lib/i18n/client";
import { getT } from "@/lib/i18n/server";
import type { NsfwMode } from "@/lib/nsfw";
import { getActiveTimerView } from "@/lib/view-models";
import { Footer } from "@/components/layout/footer";
import { MobileHeader, MobileTabs, Sidebar, type NavUser } from "@/components/layout/nav";
import { SectionBoundary } from "@/components/layout/section-boundary";
import { TimerTitle } from "@/components/layout/timer-title";
import { QuickAddHost } from "@/components/tracker/quick-add";

/**
 * The signed-in chrome, shared by the app and the public pages a member can also
 * open (profiles, guides, tools): a Toggl-style sidebar on desktop; a top bar and a
 * bottom tab bar below lg. The running timer is fetched here so every page can show
 * and stop it.
 */
export async function AppShell({ user, nsfwMode, banner, children }: { user: NavUser; nsfwMode: NsfwMode; banner?: ReactNode; children: ReactNode }) {
  const t = await getT();
  const [timer, notifications] = t.titles(await Promise.all([getActiveTimerView(user.id), getNotifications(user.id)]));
  return (
    <I18nProvider locale={t.locale}>
    {banner}
    <div className="flex flex-1" data-ui-locale={t.locale}>
      {/* Each piece of chrome fails on its own: a broken sidebar must not take the page with it. */}
      <SectionBoundary name="sidebar" fallback={<FallbackNav />}>
        <Sidebar user={user} timer={timer} notifications={notifications} />
      </SectionBoundary>
      <div className="flex min-w-0 flex-1 flex-col">
        <SectionBoundary name="mobile-header" fallback={null}>
          <MobileHeader user={user} timer={timer} notifications={notifications} />
        </SectionBoundary>
        {/* The attribute lifts the adult-cover blur on first paint (globals.css). */}
        <main
          className="mx-auto w-full max-w-[1320px] flex-1 px-4 pt-6 pb-10 sm:px-6 lg:px-8 lg:pt-8"
          data-adult-covers={nsfwMode === "show" ? "show" : undefined}
          data-nsfw-mode={nsfwMode}
        >
          <SectionBoundary name="page">{children}</SectionBoundary>
        </main>
        {/* Bottom padding clears the mobile tab bar. */}
        <Footer variant="app" className="pb-28 lg:pb-0" containerClassName="max-w-[1320px] sm:px-6 lg:px-8" homeHref="/dashboard" t={t} />
      </div>
      <SectionBoundary name="mobile-tabs" fallback={null}>
        <MobileTabs />
      </SectionBoundary>
      <SectionBoundary name="quick-add" fallback={null}>
        <QuickAddHost timerRunning={timer !== null} />
      </SectionBoundary>
      <SectionBoundary name="timer-title" fallback={null}>
        <TimerTitle timer={timer} />
      </SectionBoundary>
    </div>
    </I18nProvider>
  );
}

/** Plain links in the sidebar's place if it ever fails to render. */
function FallbackNav() {
  const links: [string, string][] = [
    ["/dashboard", "Journal"],
    ["/stats", "Reports"],
    ["/library", "Library"],
    ["/community", "Activity"],
    ["/settings", "Settings"],
  ];
  return (
    <nav aria-label="Main" className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col gap-1 border-r border-border p-4 text-sm lg:flex">
      {links.map(([href, label]) => (
        <a key={href} href={href} className="rounded-md px-2.5 py-1.5 hover:bg-muted">
          {label}
        </a>
      ))}
    </nav>
  );
}
