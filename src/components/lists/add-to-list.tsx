"use client";

import Link from "next/link";
import { useState, useTransition, type FormEvent, type ReactElement } from "react";
import { Loader2, Plus } from "lucide-react";
import { toast } from "sonner";
import { addListItem, createList, getMyListsFor, type ListTarget, removeListItem } from "@/actions/lists";
import { useT } from "@/lib/i18n/client";
import { LIST_TITLE_MAX, listPath } from "@/lib/lists";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

interface Row {
  id: string;
  slug: string;
  title: string;
  itemCount: number;
  has: boolean;
}

/** Your lists as checkboxes, and a box to start a new one, for any title you can see. */
export function AddToList({ target, trigger, align = "start" }: { target: ListTarget; trigger: ReactElement; align?: "start" | "end" }) {
  const t = useT();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [mediaItemId, setMediaItemId] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [pending, startTransition] = useTransition();

  function load() {
    startTransition(async () => {
      const res = await getMyListsFor(target).catch(() => null);
      if (!res?.ok) {
        toast.error(t("Could not load your lists"));
        return;
      }
      setRows(res.data.lists);
      setMediaItemId(res.data.mediaItemId);
    });
  }

  function toggle(row: Row) {
    const next = !row.has;
    const set = (has: boolean, itemCount: number) => setRows((rs) => rs?.map((r) => (r.id === row.id ? { ...r, has, itemCount } : r)) ?? null);
    set(next, row.itemCount + (next ? 1 : -1));
    startTransition(async () => {
      const res = next ? await addListItem(row.id, mediaItemId ? { mediaItemId } : target) : await removeListItem(row.id, mediaItemId!);
      if (!res.ok) {
        set(row.has, row.itemCount);
        toast.error(t(res.error));
        return;
      }
      if ("mediaItemId" in res.data) setMediaItemId(res.data.mediaItemId as string);
      set(next, res.data.itemCount);
    });
  }

  function create(e: FormEvent) {
    e.preventDefault();
    e.stopPropagation();
    if (!title.trim() || pending) return;
    startTransition(async () => {
      const made = await createList({ title });
      if (!made.ok) {
        toast.error(t(made.error));
        return;
      }
      const added = await addListItem(made.data.id, mediaItemId ? { mediaItemId } : target);
      if (!added.ok) toast.error(t(added.error));
      else setMediaItemId(added.data.mediaItemId);
      setRows((rs) => [{ id: made.data.id, slug: made.data.slug, title: title.trim(), itemCount: added.ok ? 1 : 0, has: added.ok }, ...(rs ?? [])]);
      setTitle("");
    });
  }

  return (
    <Popover onOpenChange={(open) => open && load()}>
      <PopoverTrigger render={trigger} />
      <PopoverContent align={align} className="p-2">
        <p className="px-1 pb-1.5 text-xs font-medium text-muted-foreground">{t("Add to list")}</p>
        {rows === null ? (
          <p className="flex items-center gap-2 px-1 py-2 text-xs text-muted-foreground">
            <Loader2 className="size-3.5 animate-spin" /> {t("Loading your lists…")}
          </p>
        ) : rows.length === 0 ? (
          <p className="px-1 py-1.5 text-xs text-muted-foreground">{t("You don't have any lists yet.")}</p>
        ) : (
          <ul className="grid max-h-56 gap-px overflow-y-auto">
            {rows.map((r) => (
              <li key={r.id} className="flex items-center gap-1 rounded-sm hover:bg-muted">
                <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 px-1.5 py-1.5">
                  <input type="checkbox" checked={r.has} disabled={pending} onChange={() => toggle(r)} className="size-4 accent-[var(--viz-series)]" />
                  <span className="min-w-0 flex-1 truncate">{r.title}</span>
                </label>
                <Link href={listPath(r.slug)} className="px-1.5 text-xs text-muted-foreground tabular-nums hover:text-foreground" aria-label={t("Open {title}, {itemCount} titles", { title: r.title, itemCount: r.itemCount })}>
                  {r.itemCount}
                </Link>
              </li>
            ))}
          </ul>
        )}
        <form onSubmit={create} className="mt-2 flex items-center gap-1.5 border-t border-border pt-2">
          <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={LIST_TITLE_MAX} placeholder={t("New list…")} aria-label={t("New list title")} className="h-7 text-xs" />
          <Button type="submit" size="icon-sm" variant="outline" disabled={pending || title.trim().length < 2} aria-label={t("Create the list and add this title")}>
            <Plus />
          </Button>
        </form>
      </PopoverContent>
    </Popover>
  );
}
