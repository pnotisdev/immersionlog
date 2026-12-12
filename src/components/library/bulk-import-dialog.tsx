"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition, type ChangeEvent, type FormEvent } from "react";
import { FileUp, Loader2, Upload } from "lucide-react";
import { toast } from "sonner";
import { importAniListAction, importJsonBackupAction, importMalXmlAction, importSessionsCsvAction } from "@/actions/bulk-import";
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
              Restore an immersionlog JSON backup, or bring in history from AniList, MyAnimeList, Toggl Track, or CSV. Existing entries are never overwritten.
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
  const [includePlanning, setIncludePlanning] = useState(false);

  function submitAniList(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    startTransition(async () => {
      const res = await importAniListAction(aniUser, includePlanning);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      const { imported, skipped } = res.data;
      toast.success(`Imported ${imported} ${imported === 1 ? "title" : "titles"}${skipped ? ` (${skipped} already in library)` : ""}`);
      router.refresh();
      onDone();
    });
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
      <TabsList className="w-full">
        <TabsTrigger value="backup" className="flex-1">
          Backup (JSON)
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
          <p className="text-sm text-muted-foreground">
            Export your anime or manga list from MyAnimeList (<span className="font-medium text-foreground">Profile → List Export</span>, unzipped{" "}
            <code className="font-mono text-xs">.xml</code>), then upload it here.
          </p>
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
          <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-line-strong px-4 py-7 text-center transition-colors hover:bg-muted/50">
            {pending ? <Loader2 className="size-5 animate-spin text-primary" /> : <FileUp className="size-5 text-muted-foreground" />}
            <span className="text-sm font-medium">{pending ? "Importing MAL list…" : "Choose MAL .xml file"}</span>
            <span className="text-xs text-dim">Max 10 MB · Up to 250 titles</span>
            <input type="file" accept=".xml,text/xml,application/xml" onChange={onMalFile} disabled={pending} className="sr-only" />
          </label>
        </div>
      </TabsContent>
    </Tabs>
  );
}
