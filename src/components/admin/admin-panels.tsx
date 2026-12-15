"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition, type FormEvent } from "react";
import { toast } from "sonner";
import { banUserAction, setClubHidden, setListHidden, setSessionHidden, setUserRoleAction, unbanUserAction } from "@/actions/admin";
import { dismissPostReports, setPostHidden } from "@/actions/posts";
import type { AdminClubRow, AdminListRow, AdminSessionNoteRow, AdminUserRow } from "@/lib/admin-queries";
import { listPath } from "@/lib/lists";
import type { AdminPostRow } from "@/lib/post-queries";
import { postPath } from "@/lib/posts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function UsersTable({ users, viewerId }: { users: AdminUserRow[]; viewerId: string }) {
  const router = useRouter();
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [banTarget, setBanTarget] = useState<AdminUserRow | null>(null);
  const [, startTransition] = useTransition();

  function run(id: string, fn: () => Promise<{ ok: boolean; error?: string }>) {
    setPendingId(id);
    startTransition(async () => {
      const res = await fn();
      setPendingId(null);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      router.refresh();
    });
  }

  function submitBan(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!banTarget) return;
    const reason = String(new FormData(e.currentTarget).get("reason") ?? "").trim();
    const id = banTarget.id;
    setBanTarget(null);
    run(id, () => banUserAction(id, reason || undefined));
  }

  return (
    <div className="grid gap-2">
      {users.map((u) => {
        const isAdminRole = u.role?.split(",").includes("admin");
        const busy = pendingId === u.id;
        return (
          <div key={u.id} className="flex flex-wrap items-center gap-3 rounded-lg border p-3">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <span className="truncate text-sm font-medium">{u.name}</span>
                {isAdminRole && <Badge variant="secondary">admin</Badge>}
                {u.banned && <Badge variant="destructive">banned</Badge>}
              </div>
              <div className="truncate text-xs text-muted-foreground">{u.email}</div>
              {u.banned && u.banReason && <div className="mt-0.5 text-xs text-muted-foreground">Reason: {u.banReason}</div>}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {u.id !== viewerId && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={busy}
                  onClick={() => run(u.id, () => setUserRoleAction(u.id, isAdminRole ? "user" : "admin"))}
                >
                  {isAdminRole ? "Revoke admin" : "Make admin"}
                </Button>
              )}
              {u.id !== viewerId &&
                (u.banned ? (
                  <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => run(u.id, () => unbanUserAction(u.id))}>
                    Unban
                  </Button>
                ) : (
                  <Button type="button" variant="destructive" size="sm" disabled={busy} onClick={() => setBanTarget(u)}>
                    Ban
                  </Button>
                ))}
            </div>
          </div>
        );
      })}
      {users.length === 0 && <p className="text-sm text-muted-foreground">No users match.</p>}

      <Dialog open={banTarget !== null} onOpenChange={(next) => !next && setBanTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Ban {banTarget?.name}</DialogTitle>
            <DialogDescription>
              They&apos;ll be signed out everywhere and unable to sign back in until unbanned. This does not delete their data.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={submitBan} className="grid gap-3">
            <div className="grid gap-1.5">
              <Label htmlFor="ban-reason">Reason (optional, shown to admins only)</Label>
              <Input id="ban-reason" name="reason" autoFocus />
            </div>
            <DialogFooter showCloseButton>
              <Button type="submit" variant="destructive">
                Ban user
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export function SessionNotesList({ sessions }: { sessions: AdminSessionNoteRow[] }) {
  const router = useRouter();
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  function toggle(id: string, hidden: boolean) {
    setPendingId(id);
    startTransition(async () => {
      const res = await setSessionHidden(id, hidden);
      setPendingId(null);
      if (!res.ok) toast.error(res.error);
      else router.refresh();
    });
  }

  return (
    <div className="grid gap-2">
      {sessions.map((s) => (
        <div key={s.id} className="flex items-start gap-3 rounded-lg border p-3">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <span className="font-medium text-foreground">{s.userName}</span>
              <span>{new Date(s.startedAt).toLocaleString()}</span>
              {s.hidden && <Badge variant="destructive">hidden</Badge>}
            </div>
            <p className="mt-1 text-sm">{s.notes}</p>
          </div>
          <Button type="button" variant="outline" size="sm" disabled={pendingId === s.id} onClick={() => toggle(s.id, !s.hidden)}>
            {s.hidden ? "Unhide" : "Hide"}
          </Button>
        </div>
      ))}
      {sessions.length === 0 && <p className="text-sm text-muted-foreground">No session notes yet.</p>}
    </div>
  );
}

export function ClubsList({ clubs }: { clubs: AdminClubRow[] }) {
  const router = useRouter();
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  function toggle(id: string, hidden: boolean) {
    setPendingId(id);
    startTransition(async () => {
      const res = await setClubHidden(id, hidden);
      setPendingId(null);
      if (!res.ok) toast.error(res.error);
      else router.refresh();
    });
  }

  return (
    <div className="grid gap-2">
      {clubs.map((c) => (
        <div key={c.id} className="flex items-start gap-3 rounded-lg border p-3">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span className="text-sm font-medium">{c.name}</span>
              <Badge variant="outline">{c.visibility}</Badge>
              {c.hidden && <Badge variant="destructive">hidden</Badge>}
            </div>
            <div className="text-xs text-muted-foreground">Owner: {c.ownerName}</div>
            {c.description && <p className="mt-1 text-sm text-muted-foreground">{c.description}</p>}
          </div>
          <Button type="button" variant="outline" size="sm" disabled={pendingId === c.id} onClick={() => toggle(c.id, !c.hidden)}>
            {c.hidden ? "Unhide" : "Hide"}
          </Button>
        </div>
      ))}
      {clubs.length === 0 && <p className="text-sm text-muted-foreground">No clubs yet.</p>}
    </div>
  );
}

export function ListsList({ lists }: { lists: AdminListRow[] }) {
  const router = useRouter();
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  function toggle(id: string, hidden: boolean) {
    setPendingId(id);
    startTransition(async () => {
      const res = await setListHidden(id, hidden);
      setPendingId(null);
      if (!res.ok) toast.error(res.error);
      else router.refresh();
    });
  }

  return (
    <div className="grid gap-2">
      {lists.map((l) => (
        <div key={l.id} className="flex items-start gap-3 rounded-lg border p-3">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <a href={listPath(l.slug)} target="_blank" rel="noreferrer" className="text-sm font-medium hover:underline">
                {l.title}
              </a>
              <Badge variant="outline">{l.visibility}</Badge>
              {l.isNsfw && <Badge variant="outline">18+</Badge>}
              {l.hidden && <Badge variant="destructive">hidden</Badge>}
            </div>
            <div className="text-xs text-muted-foreground">
              {l.ownerName} · {l.itemCount} titles
            </div>
            {l.description && <p className="mt-1 line-clamp-3 text-sm text-muted-foreground">{l.description}</p>}
          </div>
          <Button type="button" variant="outline" size="sm" disabled={pendingId === l.id} onClick={() => toggle(l.id, !l.hidden)}>
            {l.hidden ? "Unhide" : "Hide"}
          </Button>
        </div>
      ))}
      {lists.length === 0 && <p className="text-sm text-muted-foreground">No lists yet.</p>}
    </div>
  );
}

export function PostsList({ posts }: { posts: AdminPostRow[] }) {
  const router = useRouter();
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  function run(id: string, action: () => Promise<{ ok: boolean; error?: string }>) {
    setPendingId(id);
    startTransition(async () => {
      const res = await action();
      setPendingId(null);
      if (!res.ok) toast.error(res.error ?? "Something went wrong");
      else router.refresh();
    });
  }

  return (
    <div className="grid gap-2">
      {posts.map((p) => (
        <div key={p.id} className="flex items-start gap-3 rounded-lg border p-3">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <a href={postPath(p.username, p.slug)} target="_blank" rel="noreferrer" className="text-sm font-medium hover:underline">
                {p.title}
              </a>
              {p.reports > 0 && <Badge variant="destructive">{p.reports} report{p.reports === 1 ? "" : "s"}</Badge>}
              {p.hidden && <Badge variant="outline">hidden</Badge>}
            </div>
            <div className="text-xs text-muted-foreground">
              {p.userName} · {p.publishedAt ? new Date(p.publishedAt).toLocaleString() : "draft"}
            </div>
            {p.reasons.length > 0 && (
              <ul className="mt-1 grid gap-0.5 text-sm text-muted-foreground">
                {p.reasons.map((r, i) => (
                  <li key={i}>“{r}”</li>
                ))}
              </ul>
            )}
          </div>
          <div className="flex shrink-0 gap-2">
            {p.reports > 0 && (
              <Button type="button" variant="ghost" size="sm" disabled={pendingId === p.id} onClick={() => run(p.id, () => dismissPostReports(p.id))}>
                Dismiss
              </Button>
            )}
            <Button type="button" variant="outline" size="sm" disabled={pendingId === p.id} onClick={() => run(p.id, () => setPostHidden(p.id, !p.hidden))}>
              {p.hidden ? "Unhide" : "Hide"}
            </Button>
          </div>
        </div>
      ))}
      {posts.length === 0 && <p className="text-sm text-muted-foreground">No posts yet.</p>}
    </div>
  );
}
