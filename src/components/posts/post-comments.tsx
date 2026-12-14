"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { MessageCircle, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { addPostComment, deletePostComment } from "@/actions/comments";
import type { CommentView } from "@/lib/comment-queries";
import { Avatar } from "@/components/ranking/avatar";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

export function PostComments({
  postId,
  postAuthorId,
  viewerId,
  initialComments,
}: {
  postId: string;
  postAuthorId: string;
  viewerId: string | null;
  initialComments: CommentView[];
}) {
  const [comments, setComments] = useState<CommentView[]>(initialComments);
  const [body, setBody] = useState("");
  const [pending, startTransition] = useTransition();

  function submit(e?: React.FormEvent) {
    e?.preventDefault();
    const text = body.trim();
    if (!text || pending) return;
    startTransition(async () => {
      const res = await addPostComment(postId, text);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setComments((prev) => [...prev, res.data]);
      setBody("");
    });
  }

  function remove(commentId: string) {
    startTransition(async () => {
      const res = await deletePostComment(commentId);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setComments((prev) => prev.filter((c) => c.id !== commentId));
    });
  }

  return (
    <section id="comments" aria-labelledby="comments-heading" className="mt-10 border-t border-border pt-6">
      <h2 id="comments-heading" className="flex items-center gap-2 text-sm font-semibold text-foreground">
        <MessageCircle className="size-4 text-muted-foreground" />
        Replies {comments.length > 0 && <span className="font-normal text-muted-foreground tabular-nums">({comments.length})</span>}
      </h2>

      {comments.length > 0 ? (
        <ul className="mt-4 divide-y divide-border/70">
          {comments.map((c) => {
            const canDelete = viewerId === c.userId || viewerId === postAuthorId;
            return (
              <li key={c.id} className="flex items-start gap-3 py-3.5 first:pt-1">
                <Link href={c.username ? `/u/${c.username}` : "/community"} className="mt-0.5 shrink-0">
                  <Avatar name={c.name} image={c.image} size="sm" />
                </Link>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <Link href={c.username ? `/u/${c.username}` : "/community"} className="font-medium text-foreground hover:underline">
                      {c.name}
                    </Link>
                    <div className="flex items-center gap-2 text-dim">
                      <time dateTime={c.createdAt}>
                        {new Date(c.createdAt).toLocaleDateString("en", { month: "short", day: "numeric" })}
                      </time>
                      {canDelete && (
                        <button
                          type="button"
                          onClick={() => remove(c.id)}
                          disabled={pending}
                          aria-label="Delete reply"
                          className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-destructive"
                        >
                          <Trash2 className="size-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                  <p className="mt-1 whitespace-pre-line break-words text-sm leading-relaxed text-foreground/90">{c.body}</p>
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="mt-3 text-sm text-muted-foreground">No replies yet. Start a conversation below.</p>
      )}

      {viewerId ? (
        <form onSubmit={submit} className="mt-5 grid gap-2.5">
          <Textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === "Enter") submit();
            }}
            placeholder="Write a reply…"
            rows={2}
            maxLength={1000}
          />
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] text-dim">Ctrl/Cmd + Enter to post</span>
            <Button type="submit" size="sm" disabled={pending || body.trim().length === 0}>
              {pending ? "Posting…" : "Post reply"}
            </Button>
          </div>
        </form>
      ) : (
        <p className="mt-4 text-sm text-muted-foreground">
          <Link href="/login" className="font-medium text-primary hover:underline">
            Sign in
          </Link>{" "}
          to leave a reply.
        </p>
      )}
    </section>
  );
}
