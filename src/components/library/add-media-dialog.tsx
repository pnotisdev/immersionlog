"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition, type FormEvent } from "react";
import { Plus, Search } from "lucide-react";
import { toast } from "sonner";
import { addFromSearch, addManual } from "@/actions/library";
import { ENTRY_STATUSES, UNITS, type EntryStatus, type MediaType, type Unit } from "@/db/schema";
import type { Translate } from "@/lib/i18n";
import { useT } from "@/lib/i18n/client";
import { effectiveSearchSource, MEDIA_TYPE_META, PICKABLE_MEDIA_TYPES, SOURCE_LABELS, STATUS_LABELS, UNIT_LABELS } from "@/lib/media";
import type { SearchResult } from "@/lib/sources";
import { mediaPath } from "@/lib/title-path";
import { LinkHint, LinkImport, supportedSourcesLine } from "@/components/library/link-import";
import { useMediaSearch } from "@/lib/use-media-search";
import { TmdbLogo } from "@/components/media/tmdb-logo";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

const typeItems = (tr: Translate): Record<string, string> => Object.fromEntries(PICKABLE_MEDIA_TYPES.map((type) => [type, tr(MEDIA_TYPE_META[type].label)]));
const statusItems = (tr: Translate): Record<string, string> => Object.fromEntries(Object.entries(STATUS_LABELS).map(([k, label]) => [k, tr(label)]));
const NONE = "__none__";
const unitItems = (tr: Translate): Record<string, string> => ({
  [NONE]: tr("no unit"),
  ...Object.fromEntries(Object.entries(UNIT_LABELS).map(([k, label]) => [k, tr(label)])),
});

export function AddMediaDialog({ defaultType = "anime" }: { defaultType?: MediaType }) {
  const tr = useT();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)}>
        <Plus /> {tr("Add media")}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>{tr("Add to library")}</DialogTitle>
            <DialogDescription>{tr("Search AniList, VNDB, TMDB, Syosetu, YouTube, or Google Books / NDL, paste a link from a store or database, or add something by hand.")}</DialogDescription>
          </DialogHeader>
          {open && <AddMediaBody defaultType={defaultType} onDone={() => setOpen(false)} />}
        </DialogContent>
      </Dialog>
    </>
  );
}

type Mode = "search" | "link" | "manual";

function AddMediaBody({ defaultType, onDone }: { defaultType: MediaType; onDone: () => void }) {
  const tr = useT();
  const router = useRouter();
  const [type, setType] = useState<MediaType>(defaultType);
  const [status, setStatus] = useState<EntryStatus>("planning");
  const [mode, setMode] = useState<Mode>("search");
  const [url, setUrl] = useState("");
  // What a failed import did manage to read, pre-filled into the manual form.
  const [prefill, setPrefill] = useState<{ n: number; data: Partial<SearchResult> } | null>(null);
  const searchSource = effectiveSearchSource(type);
  const importable = MEDIA_TYPE_META[type].importSources.length > 0;
  // A type without the chosen mode falls through to the next one that exists.
  const tab: Mode = mode === "search" && !searchSource ? (importable ? "link" : "manual") : mode === "link" && !importable ? "manual" : mode;
  const supported = supportedSourcesLine(type);

  function fallBackToManual(partial: Partial<SearchResult>) {
    setPrefill((p) => ({ n: (p?.n ?? 0) + 1, data: partial }));
    setMode("manual");
    toast.message(tr("Couldn't read everything from that page. The site may have changed; check the details and add it manually."));
  }

  return (
    <div className="grid gap-4">
      <div className="grid grid-cols-2 gap-3">
        <div className="grid gap-1.5">
          <Label htmlFor="add-type">{tr("Type")}</Label>
          <Select items={typeItems(tr)} value={type} onValueChange={(v) => setType(v as MediaType)}>
            <SelectTrigger id="add-type" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {PICKABLE_MEDIA_TYPES.map((t) => (
                <SelectItem key={t} value={t}>
                  {tr(MEDIA_TYPE_META[t].label)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="add-status">{tr("Status")}</Label>
          <Select items={statusItems(tr)} value={status} onValueChange={(v) => setStatus(v as EntryStatus)}>
            <SelectTrigger id="add-status" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {ENTRY_STATUSES.map((s) => (
                <SelectItem key={s} value={s}>
                  {tr(STATUS_LABELS[s])}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <Tabs value={tab} onValueChange={(v) => setMode(v as Mode)}>
        <TabsList>
          <TabsTrigger value="search" disabled={!searchSource}>
            {searchSource ? tr("Search ({source})", { source: SOURCE_LABELS[searchSource] }) : tr("Search")}
          </TabsTrigger>
          <TabsTrigger value="link" disabled={!importable}>
            {tr("Paste a link")}
          </TabsTrigger>
          <TabsTrigger value="manual">{tr("Manual")}</TabsTrigger>
        </TabsList>
        <TabsContent value="search" className="pt-3">
          <SearchTab type={type} status={status} onDone={onDone} />
        </TabsContent>
        <TabsContent value="link" className="pt-3">
          <div className="grid gap-3">
            <div className="grid gap-1.5">
              <Input
                autoFocus
                type="url"
                inputMode="url"
                aria-label={tr("Link to the title's page")}
                placeholder="https://…"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
              />
              {supported && <p className="text-xs text-muted-foreground">{tr("Supported: {supported}", { supported })}</p>}
              <LinkHint url={url} />
            </div>
            <LinkImport
              url={url}
              type={type}
              status={status}
              onFallback={fallBackToManual}
              onAdded={({ mediaItemId, slug }) => {
                onDone();
                router.push(mediaPath({ id: mediaItemId, slug }));
              }}
            />
          </div>
        </TabsContent>
        <TabsContent value="manual" className="pt-3">
          <ManualTab key={`${type}:${prefill?.n ?? 0}`} type={type} status={status} onDone={onDone} prefill={prefill?.data} />
        </TabsContent>
      </Tabs>
    </div>
  );
}

function SearchTab({ type, status, onDone }: { type: MediaType; status: EntryStatus; onDone: () => void }) {
  const tr = useT();
  const router = useRouter();
  const [q, setQ] = useState("");
  const [pending, startTransition] = useTransition();
  const [addingId, setAddingId] = useState<string | null>(null);

  const query = q.trim();
  const active = query.length >= 2;
  const { results, warning, loading } = useMediaSearch(type, query);

  function add(r: SearchResult) {
    setAddingId(r.sourceId);
    startTransition(async () => {
      const res = await addFromSearch(r, status);
      setAddingId(null);
      if (!res.ok) {
        toast.error(tr(res.error));
        return;
      }
      toast.success(tr("Added “{title}”", { title: r.title }));
      onDone();
      router.push(mediaPath({ id: res.data.mediaItemId, slug: res.data.slug }));
    });
  }

  return (
    <div className="grid gap-3">
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          autoFocus
          placeholder={tr("Search {type}…", { type: effectiveSearchSource(type) === "jiten" ? "Jiten.moe" : tr.inline(tr(MEDIA_TYPE_META[type].label)) })}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          className="pl-8"
        />
      </div>
      {/* TMDB's terms require visible attribution wherever their data appears, not just
          a text mention in the tab label — see src/components/media/tmdb-logo.tsx. */}
      {MEDIA_TYPE_META[type].searchSource === "tmdb" && (
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <TmdbLogo className="h-3 w-auto" /> {tr("results from The Movie Database")}
        </p>
      )}
      {active && warning && <p className="text-sm text-muted-foreground">{warning}</p>}
      {active && loading && <p className="text-sm text-muted-foreground">{tr("Searching…")}</p>}
      {active && !loading && results.length === 0 && !warning && (
        <p className="text-sm text-muted-foreground">{tr("No results. Try pasting a link, or the Manual tab.")}</p>
      )}
      <ul className="grid gap-1">
        {(active ? results : []).map((r) => (
          <li key={r.sourceId} className="flex items-center gap-3 rounded-md p-1.5 hover:bg-muted/50">
            <div className="h-14 w-10 shrink-0 overflow-hidden rounded-sm bg-muted">
              {r.coverUrl && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={r.coverUrl} alt="" className="h-full w-full object-cover" loading="lazy" />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-medium">{r.title}</div>
              <div className="truncate text-xs text-muted-foreground">
                {r.titleNative && <span lang="ja">{r.titleNative} · </span>}
                {r.year ?? "-"}
                {r.totalAmount && r.totalUnit && ` · ${tr.amount(r.totalAmount, r.totalUnit)}`}
              </div>
            </div>
            <Button size="sm" variant="outline" onClick={() => add(r)} disabled={pending}>
              {addingId === r.sourceId ? tr("Adding…") : tr("Add")}
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function ManualTab({
  type,
  status,
  onDone,
  prefill,
}: {
  type: MediaType;
  status: EntryStatus;
  onDone: () => void;
  prefill?: Partial<SearchResult>;
}) {
  const tr = useT();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [unit, setUnit] = useState<Unit | null>(prefill?.totalUnit ?? MEDIA_TYPE_META[type].defaultUnit);

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const get = (k: string) => String(f.get(k) ?? "").trim();
    startTransition(async () => {
      const res = await addManual({
        type,
        status,
        title: get("title"),
        titleNative: get("titleNative"),
        coverUrl: get("coverUrl"),
        year: get("year") === "" ? "" : Number(get("year")),
        totalAmount: get("totalAmount") === "" ? "" : Number(get("totalAmount")),
        totalUnit: unit ?? "",
      });
      if (!res.ok) {
        toast.error(tr(res.error));
        return;
      }
      toast.success(tr("Added to library"));
      onDone();
      router.push(mediaPath({ id: res.data.mediaItemId, slug: res.data.slug }));
    });
  }

  return (
    <form onSubmit={submit} className="grid gap-3">
      <div className="grid gap-1.5">
        <Label htmlFor="m-title">{tr("Title")}</Label>
        <Input id="m-title" name="title" required maxLength={500} defaultValue={prefill?.title ?? ""} />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="m-native">{tr("Japanese title (optional)")}</Label>
        <Input id="m-native" name="titleNative" lang="ja" maxLength={500} defaultValue={prefill?.titleNative ?? ""} />
      </div>
      <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,1fr)] gap-3">
        <div className="grid gap-1.5">
          <Label htmlFor="m-cover">{tr("Cover image URL (optional)")}</Label>
          <Input id="m-cover" name="coverUrl" type="url" placeholder="https://…" defaultValue={prefill?.coverUrl ?? ""} />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="m-year">{tr("Year")}</Label>
          <Input id="m-year" name="year" type="number" min={1800} max={2200} defaultValue={prefill?.year ?? ""} />
        </div>
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="m-total">{tr("Total length (optional)")}</Label>
        <div className="grid grid-cols-2 gap-2">
          <Input id="m-total" name="totalAmount" type="number" min={1} placeholder="e.g. 12" defaultValue={prefill?.totalAmount ?? ""} />
          <Select items={unitItems(tr)} value={unit ?? NONE} onValueChange={(v) => setUnit(v === NONE ? null : (v as Unit))}>
            <SelectTrigger aria-label={tr("Unit")} className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NONE}>{tr("no unit")}</SelectItem>
              {UNITS.map((u) => (
                <SelectItem key={u} value={u}>
                  {tr(UNIT_LABELS[u])}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
      <div className="flex justify-end">
        <Button type="submit" disabled={pending}>
          {pending ? tr("Adding…") : tr("Add to library")}
        </Button>
      </div>
    </form>
  );
}
