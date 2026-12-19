"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition, type FormEvent } from "react";
import { ArrowDown, ArrowUp, ArrowUpToLine, Check, GripVertical, Library, Loader2, Plus, Search, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { openMediaFromUrl } from "@/actions/discover";
import { addListItem, bulkAddFromLibrary, createList, deleteList, removeListItem, reorderListItems, updateList, updateListItemNote, updateListItemSection } from "@/actions/lists";
import { ENTRY_STATUSES, type EntryStatus, LIST_VISIBILITIES, type ListVisibility, type MediaType } from "@/db/schema";
import { LIST_DESCRIPTION_MAX, LIST_NOTE_MAX, LIST_SECTION_MAX, LIST_TAG_SUGGESTIONS, LIST_TAGS_MAX, LIST_TITLE_MAX, type ListInput, listPath, VISIBILITY_META } from "@/lib/lists";
import { MEDIA_TYPE_META, PICKABLE_MEDIA_TYPES, STATUS_LABELS } from "@/lib/media";
import type { SearchResult } from "@/lib/sources/types";
import { useMediaSearch } from "@/lib/use-media-search";
import { cn } from "@/lib/utils";
import { Thumb } from "@/components/media/poster";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { TagChipsInput } from "@/components/ui/tag-chips-input";
import { Textarea } from "@/components/ui/textarea";

const CONTROL = "h-8 rounded-sm border border-input bg-card px-2 text-sm text-foreground outline-none focus-visible:border-ring";

/** Title, description and settings. Creates the list, or saves an existing one. */
export function ListDetailsForm({ list }: { list?: { id: string; slug: string } & Required<Omit<ListInput, "tags">> & { tags: string[]; hasAdult: boolean } }) {
  const router = useRouter();
  const [visibility, setVisibility] = useState<ListVisibility>(list?.visibility ?? "public");
  const [isRanked, setIsRanked] = useState(list?.isRanked ?? true);
  const [isNsfw, setIsNsfw] = useState(list?.isNsfw ?? false);
  const [tags, setTags] = useState<string[]>(list?.tags ?? []);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [pending, startTransition] = useTransition();

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const input: ListInput = { title: String(form.get("title") ?? ""), description: String(form.get("description") ?? ""), visibility, isRanked, isNsfw, tags };
    startTransition(async () => {
      if (!list) {
        const res = await createList(input);
        if (!res.ok) toast.error(res.error);
        else router.push(`${listPath(res.data.slug)}/edit`);
        return;
      }
      const res = await updateList(list.id, input);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setIsNsfw(res.data.isNsfw);
      toast.success("Saved");
      router.refresh();
    });
  }

  function remove() {
    startTransition(async () => {
      const res = await deleteList(list!.id);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("List deleted");
      router.push("/lists?tab=mine");
    });
  }

  return (
    <form onSubmit={submit} className="grid gap-4">
      <div className="grid gap-1.5">
        <Label htmlFor="l-title">Title</Label>
        <Input id="l-title" name="title" defaultValue={list?.title} required minLength={2} maxLength={LIST_TITLE_MAX} autoFocus={!list} placeholder="Manga I'd hand a beginner" />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="l-desc">Description</Label>
        <Textarea id="l-desc" name="description" defaultValue={list?.description} maxLength={LIST_DESCRIPTION_MAX} placeholder="Who it's for, and how you picked." />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="l-tags">Tags</Label>
        <TagChipsInput id="l-tags" tags={tags} onChange={setTags} max={LIST_TAGS_MAX} suggestions={LIST_TAG_SUGGESTIONS} lowercase placeholder="beginner, manga, romance…" />
      </div>
      <fieldset className="grid gap-1.5">
        <legend className="mb-1.5 text-sm font-medium">Who can see it</legend>
        {LIST_VISIBILITIES.map((v) => (
          <label key={v} className="flex items-center gap-2 text-sm">
            <input type="radio" name="visibility" checked={visibility === v} onChange={() => setVisibility(v)} className="size-4 accent-[var(--viz-series)]" />
            {VISIBILITY_META[v].label} <span className="text-xs text-muted-foreground">{VISIBILITY_META[v].hint}</span>
          </label>
        ))}
      </fieldset>
      <div className="grid gap-2 text-sm">
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={isRanked} onChange={(e) => setIsRanked(e.target.checked)} className="size-4 accent-[var(--viz-series)]" /> Number the titles
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={isNsfw || !!list?.hasAdult} disabled={list?.hasAdult} onChange={(e) => setIsNsfw(e.target.checked)} className="size-4 accent-[var(--viz-series)]" /> 18+ list
          {list?.hasAdult && <span className="text-xs text-muted-foreground">It has an 18+ title on it.</span>}
        </label>
      </div>
      <div className="flex items-center gap-2">
        <Button type="submit" disabled={pending}>
          {pending && <Loader2 className="animate-spin" />} {list ? "Save" : "Create list"}
        </Button>
        {list && (
          <Button type="button" variant="ghost" className="text-destructive" onClick={() => setConfirmDelete(true)}>
            Delete list
          </Button>
        )}
      </div>

      <Dialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete this list?</DialogTitle>
            <DialogDescription>Its notes, likes and comments go with it. The titles stay in your library.</DialogDescription>
          </DialogHeader>
          <DialogFooter showCloseButton>
            <Button type="button" variant="destructive" onClick={remove} disabled={pending}>
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </form>
  );
}

export interface EditorItem {
  id: string;
  mediaItemId: string;
  title: string;
  titleNative: string | null;
  coverUrl: string | null;
  type: MediaType;
  year: number | null;
  note: string | null;
  section: string | null;
}

/** Add, order and annotate the titles. Every change saves itself. */
export function ListItemsEditor({ listId, items: initial, isRanked }: { listId: string; items: EditorItem[]; isRanked: boolean }) {
  const router = useRouter();
  const [items, setItems] = useState(initial);
  // After adding a title the server sends the new rows; take them over whatever is here.
  const [seen, setSeen] = useState(initial);
  if (seen !== initial) {
    setSeen(initial);
    setItems(initial);
  }
  const [dragging, setDragging] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const order = useRef(initial.map((i) => i.id).join());
  const list = useRef<HTMLUListElement>(null);

  async function saveOrder(next: EditorItem[]) {
    const ids = next.map((i) => i.id);
    if (ids.join() === order.current) return;
    const before = order.current;
    order.current = ids.join();
    setSaving(true);
    const res = await reorderListItems(listId, ids).catch(() => null);
    setSaving(false);
    if (!res?.ok) {
      order.current = before;
      toast.error(res?.error ?? "Could not save the order");
      router.refresh();
    }
  }

  const moved = (from: number, to: number) => {
    const next = [...items];
    const [x] = next.splice(from, 1);
    next.splice(to, 0, x);
    return next;
  };
  function move(from: number, to: number) {
    if (to < 0 || to >= items.length) return;
    const next = moved(from, to);
    setItems(next);
    void saveOrder(next);
  }

  // Pointer events rather than HTML5 drag and drop, which touch screens don't have.
  function dragMove(e: React.PointerEvent) {
    if (!dragging || !list.current) return;
    const from = items.findIndex((i) => i.id === dragging);
    const rows = [...list.current.children] as HTMLElement[];
    const to = rows.findIndex((r) => {
      const b = r.getBoundingClientRect();
      return e.clientY >= b.top && e.clientY < b.bottom;
    });
    if (to >= 0 && to !== from) setItems(moved(from, to));
  }
  function dragEnd() {
    if (!dragging) return;
    setDragging(null);
    void saveOrder(items);
  }

  async function remove(item: EditorItem) {
    const before = items;
    const next = items.filter((i) => i.id !== item.id);
    setItems(next);
    order.current = next.map((i) => i.id).join();
    const res = await removeListItem(listId, item.mediaItemId).catch(() => null);
    if (!res?.ok) {
      setItems(before);
      order.current = before.map((i) => i.id).join();
      toast.error(res?.error ?? "Could not remove that title");
    }
  }

  return (
    <div className="grid gap-4">
      <AddTitles listId={listId} onList={new Set(items.map((i) => i.mediaItemId))} />
      <div className="flex items-center justify-between text-xs text-muted-foreground">
        <span>
          {items.length} title{items.length === 1 ? "" : "s"}
        </span>
        <span aria-live="polite">{saving ? "Saving order…" : ""}</span>
      </div>
      {items.length === 0 && <p className="text-meta text-dim">Search above to add the first title.</p>}
      <ul ref={list} className="grid gap-2">
        {items.map((item, i) => (
          <li key={item.id} className={cn("flex gap-3 rounded-lg border border-border bg-surface p-2.5", dragging === item.id && "border-primary opacity-80")}>
            <button
              type="button"
              aria-label={`Drag ${item.title}`}
              tabIndex={-1}
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                setDragging(item.id);
              }}
              onPointerMove={dragMove}
              onPointerUp={dragEnd}
              onPointerCancel={dragEnd}
              className="cursor-grab touch-none self-stretch text-muted-foreground hover:text-foreground active:cursor-grabbing"
            >
              <GripVertical className="size-4" />
            </button>
            {isRanked && <span className="w-6 pt-0.5 text-right text-sm text-muted-foreground tabular-nums">{i + 1}</span>}
            <Thumb src={item.coverUrl} title={item.title} />
            <ItemText item={item} />
            <div className="flex flex-col gap-0.5 sm:flex-row">
              <IconButton label={`Move ${item.title} to the top`} disabled={i === 0} onClick={() => move(i, 0)}>
                <ArrowUpToLine />
              </IconButton>
              <IconButton label={`Move ${item.title} up`} disabled={i === 0} onClick={() => move(i, i - 1)}>
                <ArrowUp />
              </IconButton>
              <IconButton label={`Move ${item.title} down`} disabled={i === items.length - 1} onClick={() => move(i, i + 1)}>
                <ArrowDown />
              </IconButton>
              <IconButton label={`Remove ${item.title}`} onClick={() => remove(item)}>
                <Trash2 />
              </IconButton>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

function IconButton({ label, ...props }: { label: string } & React.ComponentProps<typeof Button>) {
  return <Button type="button" size="icon-sm" variant="ghost" aria-label={label} title={label} {...props} />;
}

/** Title, section heading and note. A heading starts a section here that runs to the next one. */
function ItemText({ item }: { item: EditorItem }) {
  const [sectionOpen, setSectionOpen] = useState(!!item.section);
  const startSection = !sectionOpen && (
    <button type="button" onClick={() => setSectionOpen(true)} className="mt-1 text-xs text-primary hover:underline">
      Start a section here
    </button>
  );
  return (
    <div className="min-w-0 flex-1">
      {sectionOpen && <SectionField item={item} />}
      <p className="truncate text-sm font-medium">{item.title}</p>
      <p className="truncate text-xs text-muted-foreground">
        {MEDIA_TYPE_META[item.type].label}
        {item.year ? ` · ${item.year}` : ""}
        {item.titleNative && <span lang="ja"> · {item.titleNative}</span>}
      </p>
      <NoteField item={item} extra={startSection} />
    </div>
  );
}

/** A section heading above the title. Saves when you leave the box; empty removes it. */
function SectionField({ item }: { item: EditorItem }) {
  const [saved, setSaved] = useState(item.section ?? "");
  const [value, setValue] = useState(saved);
  const [pending, startTransition] = useTransition();
  function save() {
    const next = value.trim().replace(/\s+/g, " ");
    if (next === saved) return;
    startTransition(async () => {
      const res = await updateListItemSection(item.id, next);
      if (res.ok) setSaved(next);
      else toast.error(res.error);
    });
  }
  return (
    <div className="mb-1.5">
      <Input
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onBlur={save}
        maxLength={LIST_SECTION_MAX}
        aria-label={`Section heading above ${item.title}`}
        placeholder="Section heading, e.g. Phase 1. Empty removes it."
        className="h-8 text-sm font-semibold"
      />
      {(pending || value.trim() !== saved) && (
        <p className="mt-0.5 text-[11px] text-muted-foreground" aria-live="polite">
          {pending ? "Saving…" : "Not saved yet"}
        </p>
      )}
    </div>
  );
}

/** Saves when you leave the box, if it changed. */
function NoteField({ item, extra }: { item: EditorItem; extra?: React.ReactNode }) {
  const [saved, setSaved] = useState(item.note ?? "");
  const [value, setValue] = useState(saved);
  const [open, setOpen] = useState(!!item.note);
  const [pending, startTransition] = useTransition();
  if (!open)
    return (
      <div className="flex flex-wrap gap-x-3">
        <button type="button" onClick={() => setOpen(true)} className="mt-1 text-xs text-primary hover:underline">
          Add a note
        </button>
        {extra}
      </div>
    );
  function save() {
    const next = value.trim();
    if (next === saved) return;
    startTransition(async () => {
      const res = await updateListItemNote(item.id, next);
      if (res.ok) setSaved(next);
      else toast.error(res.error);
    });
  }
  return (
    <div className="mt-1.5">
      <Textarea value={value} onChange={(e) => setValue(e.target.value)} onBlur={save} maxLength={LIST_NOTE_MAX} aria-label={`Note on ${item.title}`} placeholder="Why it's here, or what to expect." className="min-h-12 text-xs md:text-xs" />
      <p className="mt-0.5 text-[11px] text-muted-foreground" aria-live="polite">
        {pending ? "Saving…" : value.trim() !== saved ? "Not saved yet" : `${value.length}/${LIST_NOTE_MAX}`}
      </p>
      {extra}
    </div>
  );
}

const SEARCH_TYPES: MediaType[] = ["anime", "manga", "visual_novel", "light_novel", "book", "youtube", "series", "movie"];

function AddTitles({ listId, onList }: { listId: string; onList: Set<string> }) {
  const router = useRouter();
  const [type, setType] = useState<MediaType>("anime");
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [added, setAdded] = useState<Map<string, string>>(new Map());
  const [importing, setImporting] = useState(false);
  const query = q.trim();
  const isUrl = /^https?:\/\/\S+$/i.test(query);
  const { results, warning, loading } = useMediaSearch(type, query, !isUrl);

  async function add(r: SearchResult) {
    const key = `${r.source}:${r.sourceId}`;
    setBusy(key);
    const res = await addListItem(listId, { source: r.source, sourceId: r.sourceId, mediaType: r.mediaType }).catch(() => null);
    setBusy(null);
    if (!res?.ok) {
      toast.error(res?.error ?? "Could not add that title");
      return;
    }
    if (!res.data.added) toast(`${r.title} is already on the list`);
    setAdded((a) => new Map(a).set(key, res.data.mediaItemId));
    router.refresh();
  }

  async function addUrl() {
    setBusy("url");
    const opened = await openMediaFromUrl(query).catch(() => null);
    const res = opened?.ok ? await addListItem(listId, { mediaItemId: opened.data.mediaItemId }).catch(() => null) : opened;
    setBusy(null);
    if (!res?.ok) {
      toast.error(res?.error ?? "Could not add that link");
      return;
    }
    setQ("");
    router.refresh();
  }

  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <select value={type} onChange={(e) => setType(e.target.value as MediaType)} aria-label="Medium" className={CONTROL}>
          {SEARCH_TYPES.map((t) => (
            <option key={t} value={t}>
              {MEDIA_TYPE_META[t].label}
            </option>
          ))}
        </select>
        <div className="relative min-w-48 flex-1">
          {loading || busy === "url" ? (
            <Loader2 className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 animate-spin text-muted-foreground" />
          ) : (
            <Search className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          )}
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && isUrl && !busy && addUrl()}
            placeholder="Search for a title, or paste a link…"
            aria-label="Search for a title to add"
            className={cn(CONTROL, "w-full pl-8")}
          />
        </div>
        {isUrl && (
          <Button type="button" onClick={addUrl} disabled={busy !== null}>
            <Plus /> Add link
          </Button>
        )}
        <Button type="button" variant="outline" onClick={() => setImporting(true)}>
          <Library /> From my library
        </Button>
      </div>
      {warning && <p className="text-xs text-muted-foreground">{warning}</p>}
      {results.length > 0 && (
        <ul className="grid max-h-80 gap-px overflow-y-auto rounded-lg border border-border p-1">
          {results.map((r) => {
            const key = `${r.source}:${r.sourceId}`;
            const id = added.get(key);
            const on = id != null && onList.has(id);
            return (
              <li key={key} className="flex items-center gap-3 rounded-md p-1.5 hover:bg-muted/50">
                <Thumb src={r.coverUrl} title={r.title} size="sm" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm">{r.title}</p>
                  <p className="truncate text-xs text-muted-foreground">
                    {[r.year, r.badges?.difficulty != null ? `Difficulty ${r.badges.difficulty.toFixed(1)}/5` : null, r.titleNative].filter(Boolean).join(" · ")}
                  </p>
                </div>
                <Button type="button" size="sm" variant="outline" onClick={() => add(r)} disabled={on || busy !== null} aria-label={`Add ${r.title}`}>
                  {busy === key ? <Loader2 className="animate-spin" /> : on ? <Check /> : <Plus />} {on ? "Added" : "Add"}
                </Button>
              </li>
            );
          })}
        </ul>
      )}
      <LibraryImport listId={listId} open={importing} onOpenChange={setImporting} />
    </div>
  );
}

function LibraryImport({ listId, open, onOpenChange }: { listId: string; open: boolean; onOpenChange: (o: boolean) => void }) {
  const router = useRouter();
  const [status, setStatus] = useState<EntryStatus | "">("finished");
  const [type, setType] = useState<MediaType | "">("");
  const [minRating, setMinRating] = useState("");
  const [pending, startTransition] = useTransition();

  function submit(e: FormEvent) {
    e.preventDefault();
    startTransition(async () => {
      const res = await bulkAddFromLibrary(listId, { status: status || undefined, type: type || undefined, minRating: minRating ? Number(minRating) : undefined });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(res.data.added ? `Added ${res.data.added} title${res.data.added === 1 ? "" : "s"}` : "Everything that matches is already on the list");
      onOpenChange(false);
      router.refresh();
    });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add from my library</DialogTitle>
          <DialogDescription>Best rated first. Titles you added by hand are left out.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="grid gap-4">
          <div className="grid grid-cols-3 gap-2 text-xs text-muted-foreground">
            <label className="grid gap-1">
              Status
              <select value={status} onChange={(e) => setStatus(e.target.value as EntryStatus | "")} className={CONTROL}>
                <option value="">Any</option>
                {ENTRY_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {STATUS_LABELS[s]}
                  </option>
                ))}
              </select>
            </label>
            <label className="grid gap-1">
              Medium
              <select value={type} onChange={(e) => setType(e.target.value as MediaType | "")} className={CONTROL}>
                <option value="">Any</option>
                {PICKABLE_MEDIA_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {MEDIA_TYPE_META[t].label}
                  </option>
                ))}
              </select>
            </label>
            <label className="grid gap-1">
              My rating
              <select value={minRating} onChange={(e) => setMinRating(e.target.value)} className={CONTROL}>
                <option value="">Any</option>
                {[9, 8, 7, 6, 5].map((r) => (
                  <option key={r} value={r}>
                    {r} or higher
                  </option>
                ))}
              </select>
            </label>
          </div>
          <DialogFooter showCloseButton>
            <Button type="submit" disabled={pending}>
              {pending && <Loader2 className="animate-spin" />} Add titles
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Where an editor goes next. */
export function DoneLink({ slug }: { slug: string }) {
  return (
    <Button variant="outline" render={<Link href={listPath(slug)} />} nativeButton={false}>
      View list
    </Button>
  );
}
