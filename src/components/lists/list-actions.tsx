"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Bookmark, Check, Copy, Download, Heart, Link2, Loader2, Pencil, Plus } from "lucide-react";
import { toast } from "sonner";
import { addExistingToLibrary } from "@/actions/library";
import { addListToPlanning, cloneList, toggleListBookmark, toggleListLike } from "@/actions/lists";
import { listPath, PLAN_BATCH } from "@/lib/lists";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";

export function ListActions({
  listId,
  slug,
  signedIn,
  isOwner,
  shareable,
  initial,
  unowned,
}: {
  listId: string;
  slug: string;
  signedIn: boolean;
  isOwner: boolean;
  /** Private lists have no link worth copying. */
  shareable: boolean;
  initial: { liked: boolean; likes: number; bookmarked: boolean; bookmarks: number };
  /** Titles on the list that aren't in the viewer's library. */
  unowned: number;
}) {
  const router = useRouter();
  const [state, setState] = useState(initial);
  const [confirm, setConfirm] = useState(false);
  const [pending, startTransition] = useTransition();
  const login = `/login?next=${encodeURIComponent(listPath(slug))}`;

  function react(kind: "like" | "bookmark") {
    if (!signedIn) {
      router.push(login);
      return;
    }
    const before = state;
    const on = kind === "like" ? !state.liked : !state.bookmarked;
    const step = on ? 1 : -1;
    setState(kind === "like" ? { ...state, liked: on, likes: state.likes + step } : { ...state, bookmarked: on, bookmarks: state.bookmarks + step });
    startTransition(async () => {
      const res = await (kind === "like" ? toggleListLike(listId) : toggleListBookmark(listId)).catch(() => null);
      if (!res?.ok) {
        setState(before);
        toast.error(res?.error ?? "Something went wrong");
        return;
      }
      const { on: now, count } = res.data;
      setState((s) => (kind === "like" ? { ...s, liked: now, likes: count } : { ...s, bookmarked: now, bookmarks: count }));
    });
  }

  function clone() {
    startTransition(async () => {
      const res = await cloneList(listId);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Copied to your lists, as private");
      router.push(`${listPath(res.data.slug)}/edit`);
    });
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(window.location.origin + listPath(slug));
      toast.success("Link copied");
    } catch {
      toast.error("Could not copy the link");
    }
  }

  function plan() {
    startTransition(async () => {
      const res = await addListToPlanning(listId);
      setConfirm(false);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      const { added, remaining } = res.data;
      toast.success(`Added ${added} title${added === 1 ? "" : "s"} as planning${remaining ? `. ${remaining} more to go.` : ""}`);
      router.refresh();
    });
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button variant="outline" onClick={() => react("like")} aria-pressed={state.liked} aria-label={`Like, ${state.likes} so far`}>
        <Heart className={cn(state.liked && "fill-current text-primary")} /> <span className="tabular-nums">{state.likes}</span>
      </Button>
      <Button variant="outline" onClick={() => react("bookmark")} aria-pressed={state.bookmarked}>
        <Bookmark className={cn(state.bookmarked && "fill-current text-primary")} /> {state.bookmarked ? "Saved" : "Save"}
        {state.bookmarks > 0 && <span className="text-muted-foreground tabular-nums">{state.bookmarks}</span>}
      </Button>
      {shareable && (
        <Button variant="outline" onClick={copyLink}>
          <Link2 /> Copy link
        </Button>
      )}
      {signedIn && (
        <Button variant="outline" onClick={clone} disabled={pending}>
          <Copy /> Clone
        </Button>
      )}
      {signedIn && unowned > 0 && (
        <Button variant="outline" onClick={() => setConfirm(true)} disabled={pending}>
          <Plus /> Plan all
        </Button>
      )}
      {/* For Obsidian, Notion or a spreadsheet: what this page shows, as a file. */}
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button variant="outline" />}>
          <Download /> Export
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          <DropdownMenuItem render={<a href={`${listPath(slug)}/list.md`} download />}>Markdown</DropdownMenuItem>
          <DropdownMenuItem render={<a href={`${listPath(slug)}/list.csv`} download />}>CSV</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {isOwner && (
        <Button render={<Link href={`${listPath(slug)}/edit`} />} nativeButton={false}>
          <Pencil /> Edit
        </Button>
      )}

      <Dialog open={confirm} onOpenChange={setConfirm}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Plan these titles?</DialogTitle>
            <DialogDescription>
              {unowned > PLAN_BATCH
                ? `${unowned} titles on this list aren't in your library. The first ${PLAN_BATCH} will be added as planning.`
                : `${unowned} title${unowned === 1 ? "" : "s"} that ${unowned === 1 ? "isn't" : "aren't"} in your library will be added as planning.`}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter showCloseButton>
            <Button onClick={plan} disabled={pending}>
              {pending && <Loader2 className="animate-spin" />} Add {Math.min(unowned, PLAN_BATCH)}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** "+ Plan" on a list row, for a title that isn't in the library yet. */
export function PlanButton({ mediaItemId, title }: { mediaItemId: string; title: string }) {
  const [added, setAdded] = useState(false);
  const [pending, startTransition] = useTransition();
  return (
    <Button
      size="sm"
      variant="outline"
      disabled={pending || added}
      aria-label={added ? `${title} is in your library` : `Add ${title} to your library as planning`}
      onClick={() =>
        startTransition(async () => {
          const res = await addExistingToLibrary(mediaItemId);
          if (res.ok) setAdded(true);
          else toast.error(res.error);
        })
      }
    >
      {added ? <Check /> : <Plus />} {added ? "Planning" : "Plan"}
    </Button>
  );
}
