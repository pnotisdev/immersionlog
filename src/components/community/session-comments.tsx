"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { MessageCircle, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { addSessionComment, deleteSessionComment } from "@/actions/comments";
import { useT } from "@/lib/i18n/client";
import type { CommentView } from "@/lib/comment-queries";
import { cn } from "@/lib/utils";
import { Avatar } from "@/components/ranking/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { KudosButton } from "./kudos-button";

export function SessionCommentsToggle({
  count,
  open,
  onToggle,
}: {
  count: number;
  open: boolean;
  onToggle: () => void;
}) {
  const t = useT();
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={open}
      aria-label={open ? t("Hide replies") : t("Reply to session")}
      className={cn(
        "-my-0.5 inline-flex items-center gap-1 rounded-sm px-1.5 py-0.5 text-xs transition-colors hover:bg-muted",
        open || count > 0 ? "text-foreground/80" : "text-muted-foreground",
      )}
    >
      <MessageCircle className="size-3.5" />
      {count > 0 && <span className="tabular-nums">{count}</span>}
    </button>
  );
}

export function SessionCommentsDrawer({
  sessionId,
  sessionOwnerId,
  viewerId,
  comments,
  onAdd,
  onDelete,
}: {
  sessionId: string;
  sessionOwnerId: string;
  viewerId: string;
  comments: CommentView[];
  onAdd: (comment: CommentView) => void;
  onDelete: (commentId: string) => void;
}) {
  const t = useT();
  const [body, setBody] = useState("");
  const [pending, startTransition] = useTransition();

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const text = body.trim();
    if (!text || pending) return;
    startTransition(async () => {
      const res = await addSessionComment(sessionId, text);
      if (!res.ok) {
        toast.error(t(res.error));
        return;
      }
      onAdd(res.data);
      setBody("");
    });
  }

  function remove(commentId: string) {
    startTransition(async () => {
      const res = await deleteSessionComment(commentId);
      if (!res.ok) {
        toast.error(t(res.error));
        return;
      }
      onDelete(commentId);
    });
  }

  return (
    <div className="mt-2.5 grid gap-2 rounded-lg border border-border/70 bg-surface/60 px-3 py-2.5">
      {comments.length > 0 && (
        <ul className="grid gap-2">
          {comments.map((c) => {
            const canDelete = viewerId === c.userId || viewerId === sessionOwnerId;
            return (
              <li key={c.id} className="flex items-start gap-2 text-xs">
                <Link href={c.username ? `/u/${c.username}` : "/community"} className="mt-0.5 shrink-0">
                  <Avatar name={c.name} image={c.image} size="xs" />
                </Link>
                <div className="min-w-0 flex-1 leading-snug">
                  <Link href={c.username ? `/u/${c.username}` : "/community"} className="font-medium text-foreground hover:underline">
                    {c.name}
                  </Link>{" "}
                  <span className="break-words text-foreground/90">{c.body}</span>
                </div>
                {canDelete && (
                  <button
                    type="button"
                    onClick={() => remove(c.id)}
                    disabled={pending}
                    aria-label={t("Delete reply")}
                    className="shrink-0 rounded p-0.5 text-muted-foreground hover:text-destructive"
                  >
                    <Trash2 className="size-3" />
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {viewerId && (
        <form onSubmit={submit} className="flex items-center gap-2">
          <Input
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder={t("Write a reply…")}
            maxLength={500}
            className="h-7 text-xs"
          />
          <Button type="submit" size="sm" variant="outline" className="h-7 px-2.5 text-xs" disabled={pending || body.trim().length === 0}>
            {pending ? "…" : t("Reply")}
          </Button>
        </form>
      )}
    </div>
  );
}

export function FeedMetaActions({
  sessionId,
  sessionOwnerId,
  viewerId,
  metaLabel,
  notes,
  initialKudos,
  initialGiven,
  initialComments,
}: {
  sessionId: string;
  sessionOwnerId: string;
  viewerId: string;
  metaLabel: React.ReactNode;
  notes: string | null;
  initialKudos: number;
  initialGiven: boolean;
  initialComments: CommentView[];
}) {
  const [open, setOpen] = useState(false);
  const [comments, setComments] = useState<CommentView[]>(initialComments);

  return (
    <>
      <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-meta text-dim">
        <span>{metaLabel}</span>
        {(sessionOwnerId !== viewerId || initialKudos > 0) && (
          <KudosButton sessionId={sessionId} initialCount={initialKudos} initialGiven={initialGiven} disabled={sessionOwnerId === viewerId} />
        )}
        {(viewerId || comments.length > 0) && (
          <SessionCommentsToggle count={comments.length} open={open} onToggle={() => setOpen((o) => !o)} />
        )}
      </div>

      {notes && <p className="mt-1.5 line-clamp-2 text-sm text-muted-foreground italic">“{notes}”</p>}

      {open && (
        <SessionCommentsDrawer
          sessionId={sessionId}
          sessionOwnerId={sessionOwnerId}
          viewerId={viewerId}
          comments={comments}
          onAdd={(c) => setComments((prev) => [...prev, c])}
          onDelete={(id) => setComments((prev) => prev.filter((c) => c.id !== id))}
        />
      )}
    </>
  );
}
