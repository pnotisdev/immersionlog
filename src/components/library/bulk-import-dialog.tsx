"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition, type ChangeEvent, type FormEvent } from "react";
import { FileUp, Loader2, Upload } from "lucide-react";
import { toast } from "sonner";
import {
  importAniListAction,
  importBookmeterAction,
  importJsonBackupAction,
  importLearnNativelyAction,
  importMalUserAction,
  importMalXmlAction,
  importSessionsCsvAction,
  importVndbAction,
} from "@/actions/bulk-import";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

const MAX_BYTES = 10 * 1024 * 1024;

export function BulkImportDialog({
  label = "Import",
  variant = "outline",
  defaultOpen = false,
}: {
  label?: string;
  variant?: "default" | "outline" | "ghost";
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <>
      <Button type="button" variant={variant} onClick={() => setOpen(true)}>
        <Upload /> {label}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Import or restore data</DialogTitle>
            <DialogDescription>
              Restore a JSON backup, or bring in your library and logs from AniList, MyAnimeList, VNDB, LearnNatively, Bookmeter, Toggl Track, or CSV.
            </DialogDescription>
          </DialogHeader>
          {open && <BulkImportBody onDone={() => setOpen(false)} />}
        </DialogContent>
      </Dialog>
    </>
  );
}

function BulkImportBody({ onDone }: { onDone: () => void }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [aniUser, setAniUser] = useState("");
  const [malUser, setMalUser] = useState("");
  const [vndbUser, setVndbUser] = useState("");
  const [nativelyUser, setNativelyUser] = useState("");
  const [bookmeterUser, setBookmeterUser] = useState("");
  const [includePlanning, setIncludePlanning] = useState(false);

  function submitListAction(
    action: () => Promise<
      | { ok: true; data: { imported: number; skipped: number; unmatched?: number } }
      | { ok: false; error: string }
    >,
  ) {
    startTransition(async () => {
      const res = await action();
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      const { imported, skipped, unmatched } = res.data;
      const notes = [skipped ? `${skipped} already in library` : null, unmatched ? `${unmatched} unmatched` : null].filter(Boolean).join(", ");
      toast.success(`Imported ${imported} ${imported === 1 ? "title" : "titles"}${notes ? ` (${notes})` : ""}`);
      router.refresh();
      onDone();
    });
  }

  function submitAniList(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    submitListAction(() => importAniListAction(aniUser, includePlanning));
  }

  function submitMalUser(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    submitListAction(() => importMalUserAction(malUser, includePlanning));
  }

  function submitVndb(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    submitListAction(() => importVndbAction(vndbUser, includePlanning));
  }

  function submitLearnNatively(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    submitListAction(() => importLearnNativelyAction(nativelyUser, includePlanning));
  }

  function submitBookmeter(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    submitListAction(() => importBookmeterAction(bookmeterUser, includePlanning));
  }

  async function onMalFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > MAX_BYTES) {
      toast.error("File must be under 10 MB.");
      return;
    }
    const text = await file.text();
    startTransition(async () => {
      const res = await importMalXmlAction(text, includePlanning);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      const { imported, skipped, unmatched } = res.data;
      const notes = [skipped ? `${skipped} already in library` : null, unmatched ? `${unmatched} unmatched` : null].filter(Boolean).join(", ");
      toast.success(`Imported ${imported} ${imported === 1 ? "title" : "titles"}${notes ? ` (${notes})` : ""}`);
      router.refresh();
      onDone();
    });
  }

  async function onCsvFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > MAX_BYTES) {
      toast.error("File must be under 10 MB.");
      return;
    }
    const text = await file.text();
    startTransition(async () => {
      const res = await importSessionsCsvAction(text);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      const { imported, duplicates, skipped } = res.data;
      const notes = [duplicates ? `${duplicates} duplicates skipped` : null, skipped ? `${skipped} invalid rows skipped` : null]
        .filter(Boolean)
        .join(", ");
      toast.success(`Imported ${imported} ${imported === 1 ? "session" : "sessions"}${notes ? ` (${notes})` : ""}`);
      router.refresh();
      onDone();
    });
  }

  async function onJsonFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > MAX_BYTES) {
      toast.error("File must be under 10 MB.");
      return;
    }
    const text = await file.text();
    startTransition(async () => {
      const res = await importJsonBackupAction(text);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      const { sessions, library, goals, grammar, kanji, duplicates } = res.data;
      const parts = [
        sessions > 0 ? `${sessions} sessions` : null,
        library > 0 ? `${library} titles` : null,
        goals > 0 ? `${goals} goals` : null,
        grammar > 0 ? `${grammar} grammar points` : null,
        kanji > 0 ? `${kanji} kanji` : null,
      ].filter(Boolean);
      const summary = parts.length > 0 ? `Restored ${parts.join(", ")}` : "Nothing new to restore";
      toast.success(`${summary}${duplicates > 0 ? ` (${duplicates} existing skipped)` : ""}`);
      router.refresh();
      onDone();
    });
  }

  return (
    <Tabs defaultValue="backup" className="mt-1">
      <TabsList className="h-auto w-full flex-wrap gap-1">
        <TabsTrigger value="backup" className="flex-1">
          Backup
        </TabsTrigger>
        <TabsTrigger value="csv" className="flex-1">
          CSV / Toggl
        </TabsTrigger>
        <TabsTrigger value="anilist" className="flex-1">
          AniList
        </TabsTrigger>
        <TabsTrigger value="mal" className="flex-1">
          MAL
        </TabsTrigger>
        <TabsTrigger value="vndb" className="flex-1">
          VNDB
        </TabsTrigger>
        <TabsTrigger value="natively" className="flex-1">
          Natively
        </TabsTrigger>
        <TabsTrigger value="bookmeter" className="flex-1">
          Bookmeter
        </TabsTrigger>
      </TabsList>

      <TabsContent value="backup" className="pt-3">
        <div className="grid gap-4">
          <p className="text-sm text-muted-foreground">
            Upload an <code className="font-mono text-xs">immersionlog-export.json</code> file to restore your sessions, library, goals, and grammar/kanji SRS progress. Existing records are kept untouched.
          </p>
          <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-line-strong px-4 py-7 text-center transition-colors hover:bg-muted/50">
            {pending ? <Loader2 className="size-5 animate-spin text-primary" /> : <FileUp className="size-5 text-muted-foreground" />}
            <span className="text-sm font-medium">{pending ? "Restoring backup…" : "Choose .json backup file"}</span>
            <span className="text-xs text-dim">Max 10 MB · Up to 25,000 sessions</span>
            <input type="file" accept=".json,application/json" onChange={onJsonFile} disabled={pending} className="sr-only" />
          </label>
        </div>
      </TabsContent>

      <TabsContent value="csv" className="pt-3">
        <div className="grid gap-4">
          <p className="text-sm text-muted-foreground">
            Supports <span className="font-medium text-foreground">Toggl Track Detailed CSV</span>,{" "}
            <span className="font-medium text-foreground">immersionlog exports</span>, or spreadsheets with{" "}
            <code className="font-mono text-xs">date</code> and <code className="font-mono text-xs">duration</code> /{" "}
            <code className="font-mono text-xs">minutes</code> columns.
          </p>
          <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-line-strong px-4 py-7 text-center transition-colors hover:bg-muted/50">
            {pending ? <Loader2 className="size-5 animate-spin text-primary" /> : <FileUp className="size-5 text-muted-foreground" />}
            <span className="text-sm font-medium">{pending ? "Importing sessions…" : "Choose .csv file"}</span>
            <span className="text-xs text-dim">Max 10 MB · Up to 25,000 sessions per upload</span>
            <input type="file" accept=".csv,text/csv" onChange={onCsvFile} disabled={pending} className="sr-only" />
          </label>
        </div>
      </TabsContent>

      <TabsContent value="anilist" className="pt-3">
        <form onSubmit={submitAniList} className="grid gap-4">
          <div className="grid gap-1.5">
            <Label htmlFor="anilist-username">AniList username</Label>
            <Input
              id="anilist-username"
              value={aniUser}
              onChange={(e) => setAniUser(e.target.value)}
              placeholder="e.g. mika"
              required
              disabled={pending}
            />
            <p className="text-xs text-muted-foreground">Imports up to 250 anime, manga, and light novels from your public AniList profile.</p>
          </div>
          <label className="flex items-center gap-2 text-sm text-muted-foreground">
            <input
              type="checkbox"
              checked={includePlanning}
              onChange={(e) => setIncludePlanning(e.target.checked)}
              disabled={pending}
              className="size-4 rounded border-input accent-primary"
            />
            Include &ldquo;Planning&rdquo; entries
          </label>
          <Button type="submit" disabled={pending || !aniUser.trim()}>
            {pending ? <Loader2 className="animate-spin" /> : <Upload />}
            {pending ? "Importing…" : "Import from AniList"}
          </Button>
        </form>
      </TabsContent>

      <TabsContent value="mal" className="pt-3">
        <div className="grid gap-4">
          <form onSubmit={submitMalUser} className="grid gap-3">
            <div className="grid gap-1.5">
              <Label htmlFor="mal-username">MyAnimeList username</Label>
              <Input
                id="mal-username"
                value={malUser}
                onChange={(e) => setMalUser(e.target.value)}
                placeholder="e.g. mika"
                required
                disabled={pending}
              />
              <p className="text-xs text-muted-foreground">Imports anime and manga directly from your public MAL profile.</p>
            </div>
            <label className="flex items-center gap-2 text-sm text-muted-foreground">
              <input
                type="checkbox"
                checked={includePlanning}
                onChange={(e) => setIncludePlanning(e.target.checked)}
                disabled={pending}
                className="size-4 rounded border-input accent-primary"
              />
              Include &ldquo;Plan to Watch / Read&rdquo; entries
            </label>
            <Button type="submit" disabled={pending || !malUser.trim()}>
              {pending ? <Loader2 className="animate-spin" /> : <Upload />}
              {pending ? "Importing…" : "Import by MAL username"}
            </Button>
          </form>

          <div className="flex items-center gap-2 text-xs text-dim">
            <span className="h-px flex-1 bg-border" />
            <span>or upload MAL .xml export</span>
            <span className="h-px flex-1 bg-border" />
          </div>

          <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-line-strong px-4 py-6 text-center transition-colors hover:bg-muted/50">
            {pending ? <Loader2 className="size-5 animate-spin text-primary" /> : <FileUp className="size-5 text-muted-foreground" />}
            <span className="text-sm font-medium">{pending ? "Importing MAL list…" : "Choose MAL .xml file"}</span>
            <span className="text-xs text-dim">Max 10 MB · Up to 250 titles</span>
            <input type="file" accept=".xml,text/xml,application/xml" onChange={onMalFile} disabled={pending} className="sr-only" />
          </label>
        </div>
      </TabsContent>

      <TabsContent value="vndb" className="pt-3">
        <form onSubmit={submitVndb} className="grid gap-4">
          <div className="grid gap-1.5">
            <Label htmlFor="vndb-username">VNDB username or user ID</Label>
            <Input
              id="vndb-username"
              value={vndbUser}
              onChange={(e) => setVndbUser(e.target.value)}
              placeholder="e.g. username or u12345"
              required
              disabled={pending}
            />
            <p className="text-xs text-muted-foreground">Imports up to 250 visual novels and votes from your public VNDB list.</p>
          </div>
          <label className="flex items-center gap-2 text-sm text-muted-foreground">
            <input
              type="checkbox"
              checked={includePlanning}
              onChange={(e) => setIncludePlanning(e.target.checked)}
              disabled={pending}
              className="size-4 rounded border-input accent-primary"
            />
            Include &ldquo;Wishlist&rdquo; entries
          </label>
          <Button type="submit" disabled={pending || !vndbUser.trim()}>
            {pending ? <Loader2 className="animate-spin" /> : <Upload />}
            {pending ? "Importing…" : "Import from VNDB"}
          </Button>
        </form>
      </TabsContent>

      <TabsContent value="natively" className="pt-3">
        <form onSubmit={submitLearnNatively} className="grid gap-4">
          <div className="grid gap-1.5">
            <Label htmlFor="natively-username">LearnNatively username</Label>
            <Input
              id="natively-username"
              value={nativelyUser}
              onChange={(e) => setNativelyUser(e.target.value)}
              placeholder="e.g. mika"
              required
              disabled={pending}
            />
            <p className="text-xs text-muted-foreground">Imports Japanese books, manga, and light novels from your public LearnNatively shelves.</p>
          </div>
          <label className="flex items-center gap-2 text-sm text-muted-foreground">
            <input
              type="checkbox"
              checked={includePlanning}
              onChange={(e) => setIncludePlanning(e.target.checked)}
              disabled={pending}
              className="size-4 rounded border-input accent-primary"
            />
            Include &ldquo;Wish list&rdquo; entries
          </label>
          <Button type="submit" disabled={pending || !nativelyUser.trim()}>
            {pending ? <Loader2 className="animate-spin" /> : <Upload />}
            {pending ? "Importing…" : "Import from LearnNatively"}
          </Button>
        </form>
      </TabsContent>

      <TabsContent value="bookmeter" className="pt-3">
        <form onSubmit={submitBookmeter} className="grid gap-4">
          <div className="grid gap-1.5">
            <Label htmlFor="bookmeter-user">Bookmeter (読書メーター) user ID or profile URL</Label>
            <Input
              id="bookmeter-user"
              value={bookmeterUser}
              onChange={(e) => setBookmeterUser(e.target.value)}
              placeholder="e.g. 123456 or https://bookmeter.com/users/123456"
              required
              disabled={pending}
            />
            <p className="text-xs text-muted-foreground">Imports reading, finished, and wish-list books from a public Bookmeter profile.</p>
          </div>
          <label className="flex items-center gap-2 text-sm text-muted-foreground">
            <input
              type="checkbox"
              checked={includePlanning}
              onChange={(e) => setIncludePlanning(e.target.checked)}
              disabled={pending}
              className="size-4 rounded border-input accent-primary"
            />
            Include &ldquo;読みたい本&rdquo; (Planning) shelf
          </label>
          <Button type="submit" disabled={pending || !bookmeterUser.trim()}>
            {pending ? <Loader2 className="animate-spin" /> : <Upload />}
            {pending ? "Importing…" : "Import from Bookmeter"}
          </Button>
        </form>
      </TabsContent>
    </Tabs>
  );
}
