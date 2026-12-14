"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { Bell, BellOff, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { markNotificationsRead, setSrsNudgesEnabled } from "@/actions/notifications";
import { pluralize } from "@/lib/format";
import type { NotificationsBundle } from "@/lib/notification-queries";
import { Avatar } from "@/components/ranking/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

function relativeTime(iso: string): string {
  const diffMin = Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 60_000));
  if (diffMin < 1) return "just now";
  if (diffMin < 60) return `${diffMin}m`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h`;
  return `${Math.floor(diffHr / 24)}d`;
}

export function NotificationsBell({
  initial,
  align = "end",
}: {
  initial: NotificationsBundle;
  align?: "start" | "end";
}) {
  const [unread, setUnread] = useState(initial.unreadCount);
  const [nudgesEnabled, setNudgesEnabled] = useState(initial.srsNudgesEnabled);
  const [pending, startTransition] = useTransition();

  const dueGrammar = nudgesEnabled ? initial.srsDue.grammar : 0;
  const dueKanji = nudgesEnabled ? initial.srsDue.kanji : 0;
  const totalDue = dueGrammar + dueKanji;

  function onOpenChange(open: boolean) {
    if (open && unread > 0) {
      setUnread(0);
      startTransition(async () => {
        await markNotificationsRead();
      });
    }
  }

  function toggleNudges() {
    const next = !nudgesEnabled;
    setNudgesEnabled(next);
    startTransition(async () => {
      const res = await setSrsNudgesEnabled(next);
      if (!res.ok) {
        setNudgesEnabled(!next);
        toast.error(res.error);
      }
    });
  }

  const label =
    unread > 0
      ? `Notifications (${unread} unread)`
      : totalDue > 0
        ? `Notifications (${totalDue} SRS reviews due)`
        : "Notifications";

  return (
    <DropdownMenu onOpenChange={onOpenChange}>
      <DropdownMenuTrigger
        render={
          <button
            type="button"
            aria-label={label}
            className="relative inline-flex size-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-foreground/[0.05] hover:text-foreground"
          />
        }
      >
        <Bell className="size-4" />
        {unread > 0 ? (
          <span
            aria-hidden
            className="absolute top-1.5 right-1.5 size-2 rounded-full bg-primary ring-2 ring-background"
          />
        ) : totalDue > 0 ? (
          <span
            aria-hidden
            className="absolute top-1.5 right-1.5 size-2 rounded-full bg-amber-500 ring-2 ring-background"
          />
        ) : null}
      </DropdownMenuTrigger>
      <DropdownMenuContent align={align} className="w-80 max-w-[calc(100vw-1rem)]">
        <div className="flex items-center justify-between px-2 py-1.5 text-xs font-medium text-muted-foreground">
          <span>Notifications</span>
          <Link href="/community" className="text-xs font-normal text-primary hover:underline">
            Community
          </Link>
        </div>
        <DropdownMenuSeparator />

        {totalDue > 0 && (
          <>
            <div className="grid gap-1.5 bg-accent/35 px-2.5 py-2">
              <p className="flex items-center gap-1.5 text-[11px] font-medium text-foreground">
                <Sparkles className="size-3 text-amber-500" /> Reviews due
              </p>
              <div className="flex flex-wrap gap-1.5">
                {dueGrammar > 0 && (
                  <Link
                    href="/grammar/review"
                    className="inline-flex h-6 items-center rounded bg-primary px-2 text-[11px] font-medium text-primary-foreground hover:opacity-90"
                  >
                    {pluralize(dueGrammar, "grammar")}
                  </Link>
                )}
                {dueKanji > 0 && (
                  <Link
                    href="/kanji/review"
                    className="inline-flex h-6 items-center rounded border border-border bg-background px-2 text-[11px] font-medium text-foreground hover:bg-muted"
                  >
                    {pluralize(dueKanji, "kanji", "kanji")}
                  </Link>
                )}
              </div>
            </div>
            <DropdownMenuSeparator />
          </>
        )}

        {initial.items.length === 0 ? (
          <p className="px-3 py-6 text-center text-xs text-muted-foreground">
            No recent activity yet. Follows, replies, club updates and difficulty votes show up here.
          </p>
        ) : (
          <div className="max-h-80 overflow-y-auto">
            {initial.items.map((n) => (
              <DropdownMenuItem key={n.id} render={<Link href={n.href} />} className="flex items-start gap-2.5 py-2">
                <Avatar name={n.actorName} image={n.actorImage} size="xs" className="mt-0.5 shrink-0" />
                <div className="min-w-0 flex-1 text-xs leading-snug">
                  <span className="font-medium text-foreground">{n.actorName}</span>{" "}
                  <span className="text-muted-foreground">{n.text}</span>
                </div>
                <span className="shrink-0 text-[11px] text-dim tabular-nums">{relativeTime(n.createdAt)}</span>
              </DropdownMenuItem>
            ))}
          </div>
        )}

        <DropdownMenuSeparator />
        <div className="flex items-center justify-between px-2 py-1">
          <button
            type="button"
            onClick={toggleNudges}
            disabled={pending}
            className="inline-flex items-center gap-1.5 text-[11px] text-muted-foreground transition-colors hover:text-foreground"
          >
            <BellOff className="size-3" />
            <span>{nudgesEnabled ? "SRS nudges: On" : "SRS nudges: Off"}</span>
          </button>
          <Link href="/settings" className="text-[11px] text-dim hover:text-foreground">
            Settings
          </Link>
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
