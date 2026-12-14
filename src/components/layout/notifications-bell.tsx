"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { Bell } from "lucide-react";
import { markNotificationsRead } from "@/actions/notifications";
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
  const [, startTransition] = useTransition();

  function onOpenChange(open: boolean) {
    if (open && unread > 0) {
      setUnread(0);
      startTransition(async () => {
        await markNotificationsRead();
      });
    }
  }

  return (
    <DropdownMenu onOpenChange={onOpenChange}>
      <DropdownMenuTrigger
        render={
          <button
            type="button"
            aria-label={unread > 0 ? `Notifications (${unread} unread)` : "Notifications"}
            className="relative inline-flex size-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-foreground/[0.05] hover:text-foreground"
          />
        }
      >
        <Bell className="size-4" />
        {unread > 0 && (
          <span
            aria-hidden
            className="absolute top-1.5 right-1.5 size-2 rounded-full bg-primary ring-2 ring-background"
          />
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent align={align} className="w-80 max-w-[calc(100vw-1rem)]">
        <div className="flex items-center justify-between px-2 py-1.5 text-xs font-medium text-muted-foreground">
          <span>Notifications</span>
          <Link href="/community" className="text-xs font-normal text-primary hover:underline">
            Community
          </Link>
        </div>
        <DropdownMenuSeparator />
        {initial.items.length === 0 ? (
          <p className="px-3 py-6 text-center text-xs text-muted-foreground">
            No recent activity yet. Follows and kudos show up here.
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
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
