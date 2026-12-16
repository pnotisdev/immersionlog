"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { useTheme } from "next-themes";
import {
  BookOpen,
  Brush,
  ChartColumnBig,
  ChevronsUpDown,
  Compass,
  Dumbbell,
  Languages,
  Library,
  ListChecks,
  LogOut,
  Menu,
  Monitor,
  Moon,
  Pause,
  PenLine,
  Play,
  Plus,
  Settings,
  Square,
  Sun,
  Target,
  Terminal,
  Timer,
  Trophy,
  User,
  Users,
  UsersRound,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { toast } from "sonner";
import { pauseTimer, resumeTimer } from "@/actions/sessions";
import { authClient } from "@/lib/auth-client";
import { formatClock } from "@/lib/format";
import { useT } from "@/lib/i18n/client";
import { MEDIA_TYPE_META } from "@/lib/media";
import type { NotificationsBundle } from "@/lib/notification-queries";
import { cn } from "@/lib/utils";
import { Wordmark } from "@/components/layout/mark";
import { NotificationsBell } from "@/components/layout/notifications-bell";
import { Avatar } from "@/components/ranking/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import type { ActiveTimerView } from "@/components/timer/timer-card";
import { useElapsed } from "@/components/timer/use-elapsed";
import { StopTimerDialog } from "@/components/tracker/stop-timer-dialog";
import { openQuickAdd } from "@/components/tracker/quick-add-event";

export interface NavUser {
  id: string;
  name: string;
  email: string;
  image: string | null;
  username: string | null;
}

interface NavLink {
  href: string;
  label: string;
  icon: LucideIcon;
  /** Extra route prefixes that should light this link up. */
  also?: string[];
}

/**
 * Everything has a place in the sidebar, grouped by what you came to do — Toggl's
 * Track / Analyze / Manage split, for immersion. Nothing hides in the account menu
 * except the account itself. Labels are English here and translated where they render.
 */
const SECTIONS: { label: string; links: NavLink[] }[] = [
  {
    label: "Track",
    links: [
      { href: "/dashboard", label: "Journal", icon: Timer, also: ["/log/new"] },
      { href: "/stats", label: "Reports", icon: ChartColumnBig, also: ["/log"] },
      { href: "/goals", label: "Goals", icon: Target },
    ],
  },
  {
    label: "Media",
    links: [
      { href: "/library", label: "Library", icon: Library, also: ["/media"] },
      { href: "/discover", label: "Discover", icon: Compass, also: ["/titles"] },
      { href: "/lists", label: "Lists", icon: ListChecks },
    ],
  },
  {
    label: "Study",
    links: [
      { href: "/grammar", label: "Grammar", icon: Languages, also: ["/grammar-guide"] },
      { href: "/kanji", label: "Kanji", icon: Brush },
      { href: "/guide", label: "Guide", icon: BookOpen },
      { href: "/tools", label: "Tools", icon: Dumbbell },
      { href: "/texthooker", label: "Texthooker", icon: Terminal },
    ],
  },
  {
    label: "Community",
    links: [
      { href: "/community", label: "Activity", icon: Users, also: ["/members", "/u", "/write"] },
      { href: "/clubs", label: "Clubs", icon: UsersRound },
      { href: "/ranking", label: "Ranking", icon: Trophy },
    ],
  },
];

const ALL_LINKS = SECTIONS.flatMap((s) => s.links);

/** The one link that should light up: the longest matching prefix wins (/log/new is Timer, /log is Reports). */
function useActiveHref() {
  const pathname = usePathname();
  let best: { href: string; len: number } | null = null;
  for (const l of ALL_LINKS) {
    for (const p of [l.href, ...(l.also ?? [])]) {
      if ((pathname === p || pathname.startsWith(p + "/")) && (!best || p.length > best.len)) best = { href: l.href, len: p.length };
    }
  }
  return best?.href ?? null;
}

// --- Desktop sidebar ---------------------------------------------------------

export function Sidebar({
  user,
  timer,
  notifications,
}: {
  user: NavUser;
  timer: ActiveTimerView | null;
  notifications: NotificationsBundle;
}) {
  const active = useActiveHref();
  const t = useT();
  return (
    // Follows the theme: a white column beside the grey canvas in light mode, a step
    // below the page in dark mode. The outer column carries the colour down the whole
    // page; the nav inside it stays put while the page scrolls.
    <div className="hidden w-60 shrink-0 border-r border-[var(--shell-sidebar-border)] bg-[var(--shell-sidebar)] lg:block">
      <aside className="sticky top-0 flex h-dvh flex-col text-foreground">
        <div className="flex h-14 shrink-0 items-center justify-between px-5 pr-3">
          <Link href="/dashboard" aria-label={t("immersionlog home")}>
            <Wordmark markSize={17} textClassName="text-[15px] font-semibold" />
          </Link>
          <NotificationsBell initial={notifications} align="start" />
        </div>

        <div className="px-3 pb-3">
          <SidebarTimer timer={timer} />
        </div>

        <nav aria-label={t("Main")} className="no-scrollbar flex-1 overflow-y-auto px-3 pb-4">
          {SECTIONS.map((s) => (
            <div key={s.label} className="mt-4 first:mt-1">
              <p className="px-2.5 pb-1 text-[11px] font-medium tracking-[0.04em] text-dim">{t(s.label)}</p>
              <ul className="grid gap-px">
                {s.links.map((l) => {
                  const on = active === l.href;
                  return (
                    <li key={l.href}>
                      <Link
                        href={l.href}
                        aria-current={on ? "page" : undefined}
                        className={cn(
                          "relative flex h-8 items-center gap-2.5 rounded-md px-2.5 text-[14px] transition-colors",
                          on
                            ? "bg-accent font-medium text-accent-foreground before:absolute before:inset-y-1.5 before:left-0 before:w-0.5 before:rounded-full before:bg-primary"
                            : "text-muted-foreground hover:bg-foreground/[0.04] hover:text-foreground",
                        )}
                      >
                        <l.icon className="size-4 shrink-0" strokeWidth={on ? 2 : 1.75} />
                        {t(l.label)}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>

        <div className="border-t border-border p-3">
          <AccountMenu user={user} variant="sidebar" />
        </div>
      </aside>
    </div>
  );
}

/**
 * The sidebar's top slot: a running timer you can pause or stop from any page, or
 * the "Track time" button that opens the quick-add dialog.
 */
function SidebarTimer({ timer }: { timer: ActiveTimerView | null }) {
  const router = useRouter();
  const t = useT();
  const elapsed = useElapsed(timer);
  const [stopOpen, setStopOpen] = useState(false);
  const [pending, startTransition] = useTransition();

  if (!timer) {
    return (
      <button
        type="button"
        onClick={() => openQuickAdd()}
        className="flex h-9 w-full items-center justify-center gap-2 rounded-md bg-primary text-sm font-medium text-primary-foreground transition-colors hover:bg-accent-hover"
      >
        <Plus className="size-4" /> {t("Track time")}
        <kbd className="ml-1 rounded border border-current/30 px-1 font-sans text-[10px] font-medium opacity-70">N</kbd>
      </button>
    );
  }

  const paused = timer.pausedAt !== null;
  const what = timer.title ?? timer.label ?? t(MEDIA_TYPE_META[timer.mediaType].label);

  function togglePause() {
    startTransition(async () => {
      const res = paused ? await resumeTimer() : await pauseTimer();
      if (!res.ok) toast.error(t(res.error));
      router.refresh();
    });
  }

  return (
    <div className={cn("rounded-lg border p-2.5", paused ? "border-border bg-foreground/[0.03]" : "border-primary/25 bg-accent")}>
      <Link href="/dashboard" className="block min-w-0">
        <p className="flex items-center gap-2 font-mono text-xl font-medium tabular-nums">
          <span className={cn("size-2 rounded-full", paused ? "bg-muted-foreground" : "bg-primary")} />
          {formatClock(elapsed)}
        </p>
        <p className="mt-0.5 truncate text-xs text-muted-foreground">{paused ? `${t("timer::Paused")} · ${what}` : what}</p>
      </Link>
      <div className="mt-2 grid grid-cols-2 gap-1.5">
        <button
          type="button"
          onClick={togglePause}
          disabled={pending}
          className="flex h-7 items-center justify-center gap-1.5 rounded-md bg-foreground/[0.07] text-xs font-medium transition-colors hover:bg-foreground/[0.11]"
        >
          {paused ? <Play className="size-3.5" /> : <Pause className="size-3.5" />} {paused ? t("Resume") : t("Pause")}
        </button>
        <button
          type="button"
          onClick={() => setStopOpen(true)}
          className="flex h-7 items-center justify-center gap-1.5 rounded-md bg-primary text-xs font-medium text-primary-foreground transition-colors hover:bg-accent-hover"
        >
          <Square className="size-3 fill-current" /> {t("Stop")}
        </button>
      </div>
      <StopTimerDialog
        timer={{ mediaType: timer.mediaType, progressUnit: timer.progressUnit, what }}
        elapsed={elapsed}
        open={stopOpen}
        onOpenChange={setStopOpen}
      />
    </div>
  );
}

function AccountMenu({ user, variant }: { user: NavUser; variant: "sidebar" | "compact" }) {
  const router = useRouter();
  const { theme, setTheme } = useTheme();
  const t = useT();

  async function signOut() {
    await authClient.signOut();
    router.push("/login");
    router.refresh();
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          variant === "sidebar" ? (
            <button
              type="button"
              className="flex w-full items-center gap-2.5 rounded-md p-1.5 text-left transition-colors hover:bg-foreground/[0.04] aria-expanded:bg-foreground/[0.04]"
            />
          ) : (
            <button type="button" aria-label={t("Account")} className="rounded-full transition-opacity hover:opacity-80" />
          )
        }
      >
        <Avatar name={user.name} image={user.image} size="sm" />
        {variant === "sidebar" && (
          <>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13px] font-medium">{user.name}</span>
              <span className="block truncate text-[11px] text-muted-foreground">{user.username ? `@${user.username}` : user.email}</span>
            </span>
            <ChevronsUpDown className="size-4 shrink-0 text-muted-foreground" />
          </>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent align={variant === "sidebar" ? "start" : "end"} side={variant === "sidebar" ? "top" : "bottom"} className="w-60">
        <DropdownMenuGroup>
          <DropdownMenuLabel className="grid gap-0.5">
            <span className="truncate text-sm font-medium text-foreground">{user.name}</span>
            <span className="truncate text-xs font-normal">{user.email}</span>
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          {/* Falls back to Settings on the practically-unreachable chance a session's
              username hasn't landed yet (e.g. mid-backfill) — never links to /u/null. */}
          <DropdownMenuItem render={<Link href={user.username ? `/u/${user.username}` : "/settings"} />}>
            <User /> {t("Your profile")}
          </DropdownMenuItem>
          <DropdownMenuItem render={<Link href="/write" />}>
            <PenLine /> {t("Write a post")}
          </DropdownMenuItem>
          <DropdownMenuItem render={<Link href="/settings" />}>
            <Settings /> {t("Settings")}
          </DropdownMenuItem>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuLabel>{t("Theme")}</DropdownMenuLabel>
          <DropdownMenuRadioGroup value={theme ?? "system"} onValueChange={(v) => setTheme(v as string)}>
            <DropdownMenuRadioItem value="light">
              <Sun /> {t("Light")}
            </DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="dark">
              <Moon /> {t("Dark")}
            </DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="system">
              <Monitor /> {t("System")}
            </DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={signOut}>
          <LogOut /> {t("Sign out")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// --- Phones and tablets --------------------------------------------------------

/** Top bar below lg: the wordmark, a running timer, and the account menu. */
export function MobileHeader({
  user,
  timer,
  notifications,
}: {
  user: NavUser;
  timer: ActiveTimerView | null;
  notifications: NotificationsBundle;
}) {
  const elapsed = useElapsed(timer);
  const t = useT();
  const pathname = usePathname();
  const paused = timer?.pausedAt != null;
  return (
    <header className="sticky top-0 z-40 border-b border-border bg-background/90 backdrop-blur-md lg:hidden">
      <div className="flex h-14 items-center gap-2 px-4">
        <Link href="/dashboard" aria-label={t("immersionlog home")}>
          <Wordmark markSize={16} textClassName="text-[15px] font-semibold" />
        </Link>
        <div className="ml-auto flex items-center gap-2">
          {timer && pathname !== "/dashboard" && (
            <Link
              href="/dashboard"
              className={cn(
                "inline-flex h-8 items-center gap-2 rounded-md border px-3 font-mono text-sm tabular-nums",
                paused ? "border-border text-muted-foreground" : "border-primary/50",
              )}
            >
              <span className={cn("size-2 rounded-full", paused ? "bg-muted-foreground" : "bg-primary")} />
              {formatClock(elapsed)}
            </Link>
          )}
          <NotificationsBell initial={notifications} />
          <AccountMenu user={user} variant="compact" />
        </div>
      </div>
    </header>
  );
}

/**
 * Pages that want the whole screen on a phone: a grammar session types into a box that
 * the on-screen keyboard and a fixed tab bar would otherwise squeeze between them.
 */
const FOCUS_ROUTES = ["/grammar/review", "/grammar/learn", "/kanji/review", "/kanji/learn"];

const TABS: NavLink[] = [ALL_LINKS[0], ALL_LINKS[1], ALL_LINKS[3]];

/** Bottom tab bar below lg: Timer, Reports, a big +, Library, and More (everything else). */
export function MobileTabs() {
  const active = useActiveHref();
  const t = useT();
  const pathname = usePathname();
  const [moreOpen, setMoreOpen] = useState(false);
  if (FOCUS_ROUTES.includes(pathname)) return null;
  const moreActive = active !== null && !TABS.some((tab) => tab.href === active);

  return (
    <>
      <nav aria-label={t("Main")} className="pb-safe fixed inset-x-0 bottom-0 z-40 border-t border-border bg-background/95 backdrop-blur-md lg:hidden">
        <div className="mx-auto grid max-w-lg grid-cols-5 items-center px-1 pt-2">
          <Tab link={TABS[0]} active={active === TABS[0].href} />
          <Tab link={TABS[1]} active={active === TABS[1].href} />
          <div className="flex justify-center">
            <button
              type="button"
              onClick={() => openQuickAdd()}
              aria-label={t("Track time")}
              className="-mt-5 flex size-13 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-md shadow-black/10 transition-transform active:scale-95"
            >
              <Plus className="size-7" strokeWidth={2.2} />
            </button>
          </div>
          <Tab link={TABS[2]} active={active === TABS[2].href} />
          <button
            type="button"
            onClick={() => setMoreOpen(true)}
            className={cn(
              "flex flex-col items-center gap-1 rounded-lg py-1.5 text-[11px] font-medium transition-colors",
              moreActive ? "text-foreground" : "text-muted-foreground",
            )}
          >
            <Menu className={cn("size-6", moreActive && "text-primary")} strokeWidth={moreActive ? 2.4 : 1.8} />
            {t("More")}
          </button>
        </div>
      </nav>

      <Dialog open={moreOpen} onOpenChange={setMoreOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogTitle className="sr-only">{t("All sections")}</DialogTitle>
          <div className="grid gap-5">
            {SECTIONS.map((s) => (
              <div key={s.label}>
                <p className="pb-2 text-xs font-medium text-muted-foreground">{t(s.label)}</p>
                <div className="grid grid-cols-3 gap-2">
                  {s.links.map((l) => (
                    <Link
                      key={l.href}
                      href={l.href}
                      onClick={() => setMoreOpen(false)}
                      className={cn(
                        "flex flex-col items-center gap-1.5 rounded-lg border px-1 py-3 text-center text-xs transition-colors",
                        active === l.href ? "border-primary/50 bg-accent text-accent-foreground" : "border-border hover:bg-muted",
                      )}
                    >
                      <l.icon className="size-5" />
                      {t(l.label)}
                    </Link>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

function Tab({ link, active }: { link: NavLink; active: boolean }) {
  const Icon = link.icon;
  const t = useT();
  return (
    <Link
      href={link.href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex flex-col items-center gap-1 rounded-lg py-1.5 text-[11px] font-medium transition-colors",
        active ? "text-foreground" : "text-muted-foreground",
      )}
    >
      <Icon className={cn("size-6", active && "text-primary")} strokeWidth={active ? 2.4 : 1.8} />
      {t(link.label)}
    </Link>
  );
}
