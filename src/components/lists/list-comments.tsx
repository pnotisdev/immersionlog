"use client";

import Link from "next/link";
import { useState, useTransition, type FormEvent } from "react";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";
import { addListComment, deleteListComment } from "@/actions/lists";
import type { ListCommentView } from "@/lib/list-queries";
import { LIST_COMMENT_MAX } from "@/lib/lists";
import { cn } from "@/lib/utils";
import { Avatar } from "@/components/ranking/avatar";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

type Me = ListCommentView["author"];

export function ListComments({
  listId,
  initial,
  me,
  canModerate,
  signInHref,
}: {
  listId: string;
  initial: ListCommentView[];
  /** Null when signed out. */
  me: Me | null;
  /** The list's owner, or an admin: may delete anyone's comment. */
  canModerate: boolean;
  signInHref: string;
}) {
  const [comments, setComments] = useState(initial);
  const [replyTo, setReplyTo] = useState<string | null>(null);
  const threads = comments.filter((c) => !c.parentId);

  async function remove(id: string) {
    const before = comments;
    setComments((cs) => cs.filter((c) => c.id !== id && c.parentId !== id));
    const res = await deleteListComment(id).catch(() => null);
    if (!res?.ok) {
      setComments(before);
      toast.error(res?.error ?? "Could not delete that comment");
    }
  }
  const added = (c: ListCommentView) => {
    setComments((cs) => [...cs, c]);
    setReplyTo(null);
  };
  const row = (c: ListCommentView) => (
    <Comment
      comment={c}
      onDelete={me && (canModerate || c.author.id === me.id) ? () => remove(c.id) : undefined}
      onReply={me ? () => setReplyTo(replyTo === c.id ? null : c.id) : undefined}
    />
  );

  return (
    <div className="grid max-w-2xl gap-5">
      {me ? (
        <Composer listId={listId} me={me} onAdded={added} />
      ) : (
        <p className="text-sm text-muted-foreground">
          <Link href={signInHref} className="text-primary hover:underline">
            Sign in
          </Link>{" "}
          to comment.
        </p>
      )}
      {threads.length === 0 && <p className="text-meta text-dim">No comments yet.</p>}
      <ul className="grid gap-5">
        {threads.map((c) => {
          const replies = comments.filter((r) => r.parentId === c.id);
          const replying = replyTo != null && (replyTo === c.id || replies.some((r) => r.id === replyTo));
          return (
            <li key={c.id}>
              {row(c)}
              {(replies.length > 0 || replying) && (
                <ul className="mt-3 ml-4 grid gap-3 border-l border-border pl-4">
                  {replies.map((r) => (
                    <li key={r.id}>{row(r)}</li>
                  ))}
                  {replying && me && (
                    <li>
                      <Composer listId={listId} me={me} parentId={c.id} onAdded={added} />
                    </li>
                  )}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function Comment({ comment: c, onDelete, onReply }: { comment: ListCommentView; onDelete?: () => void; onReply?: () => void }) {
  const [shown, setShown] = useState(!c.hasSpoiler);
  return (
    <div className="flex gap-2.5">
      <Avatar name={c.author.name} image={c.author.image} size="sm" />
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-baseline gap-x-2 text-sm">
          {c.author.username ? (
            <Link href={`/u/${c.author.username}`} className="font-medium hover:underline">
              {c.author.name}
            </Link>
          ) : (
            <span className="font-medium">{c.author.name}</span>
          )}
          <time dateTime={c.createdAt} className="text-xs text-muted-foreground" suppressHydrationWarning>
            {new Date(c.createdAt).toLocaleDateString("en", { day: "numeric", month: "short", year: "numeric" })}
          </time>
        </p>
        {shown ? (
          <p className="mt-0.5 text-sm break-words whitespace-pre-wrap">{c.body}</p>
        ) : (
          <button type="button" onClick={() => setShown(true)} className="mt-0.5 block w-full rounded-sm text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label="Spoiler. Show this comment">
            {/* Hidden from assistive tech too: a blur alone would read the spoiler out loud. */}
            <span aria-hidden className="block blur-sm select-none">
              {c.body}
            </span>
            <span className="text-xs text-muted-foreground">Spoiler. Click to show.</span>
          </button>
        )}
        <div className="mt-1 flex gap-3 text-xs text-muted-foreground">
          {onReply && (
            <button type="button" onClick={onReply} className="hover:text-foreground">
              Reply
            </button>
          )}
          {onDelete && (
            <button type="button" onClick={onDelete} className="inline-flex items-center gap-1 hover:text-destructive">
              <Trash2 className="size-3" /> Delete
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function Composer({ listId, me, parentId, onAdded }: { listId: string; me: Me; parentId?: string; onAdded: (c: ListCommentView) => void }) {
  const [body, setBody] = useState("");
  const [hasSpoiler, setHasSpoiler] = useState(false);
  const [pending, startTransition] = useTransition();

  function submit(e: FormEvent) {
    e.preventDefault();
    startTransition(async () => {
      const res = await addListComment(listId, { body, hasSpoiler, parentId });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      onAdded({ id: res.data.id, parentId: res.data.parentId, createdAt: res.data.createdAt, body: body.trim(), hasSpoiler, author: me });
      setBody("");
      setHasSpoiler(false);
    });
  }

  return (
    <form onSubmit={submit} className="grid gap-2">
      <Textarea value={body} onChange={(e) => setBody(e.target.value)} maxLength={LIST_COMMENT_MAX} autoFocus={!!parentId} placeholder={parentId ? "Write a reply…" : "Write a comment…"} aria-label={parentId ? "Reply" : "Comment"} />
      <div className="flex items-center gap-4">
        <Button type="submit" size="sm" disabled={pending || !body.trim()}>
          {pending ? "Posting…" : parentId ? "Reply" : "Comment"}
        </Button>
        <label className={cn("inline-flex items-center gap-1.5 text-xs", hasSpoiler ? "text-foreground" : "text-muted-foreground")}>
          <input type="checkbox" checked={hasSpoiler} onChange={(e) => setHasSpoiler(e.target.checked)} className="size-3.5 accent-[var(--viz-series)]" />
          Contains spoilers
        </label>
      </div>
    </form>
  );
}
