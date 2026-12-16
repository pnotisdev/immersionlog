"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition, type ChangeEvent, type FormEvent } from "react";
import { FileUp, Loader2, Upload } from "lucide-react";
import { toast } from "sonner";
import {
  backfillLibraryHoursAction,
  importAniListAction,
  importBookmeterAction,
  importJsonBackupAction,
  importLearnNativelyAction,
  importMalUserAction,
  importMalXmlAction,
  importSessionsCsvAction,
  importVndbAction,
} from "@/actions/bulk-import";
import { useT } from "@/lib/i18n/client";
import { rich } from "@/lib/i18n/rich";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

const MAX_BYTES = 10 * 1024 * 1024;

export function BulkImportDialog({
  label,
  variant = "outline",
  defaultOpen = false,
}: {
  label?: string;
  variant?: "default" | "outline" | "ghost";
  defaultOpen?: boolean;
}) {
  const t = useT();
  const [open, setOpen] = useState(defaultOpen);
  return (
    <>
      <Button type="button" variant={variant} onClick={() => setOpen(true)}>
        <Upload /> {label ?? t("Import")}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{t("Import or restore data")}</DialogTitle>
            <DialogDescription>
              {t("Restore a JSON backup, or bring in your library and logs from AniList, MyAnimeList, VNDB, LearnNatively, Bookmeter, Toggl Track, or CSV.")}
            </DialogDescription>
          </DialogHeader>
          {open && <BulkImportBody onDone={() => setOpen(false)} />}
        </DialogContent>
      </Dialog>
    </>
  );
}

function BulkImportBody({ onDone }: { onDone: () => void }) {
  const t = useT();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [aniUser, setAniUser] = useState("");
  const [malUser, setMalUser] = useState("");
  const [vndbUser, setVndbUser] = useState("");
  const [nativelyUser, setNativelyUser] = useState("");
  const [bookmeterUser, setBookmeterUser] = useState("");
  const [includePlanning, setIncludePlanning] = useState(false);
  const [logEstimatedTime, setLogEstimatedTime] = useState(true);

  function submitListAction(
    action: () => Promise<
      | { ok: true; data: { imported: number; skipped: number; unmatched?: number; sessionsLogged?: number; secondsLogged?: number } }
      | { ok: false; error: string }
    >,
  ) {
    startTransition(async () => {
      const res = await action();
      if (!res.ok) {
        toast.error(t(res.error));
        return;
      }
      const { imported, skipped, unmatched, secondsLogged } = res.data;
      const notes = [
        secondsLogged && secondsLogged > 0 ? `logged ~${t.duration(secondsLogged)}` : null,
        skipped ? t("{skipped} already in library", { skipped }) : null,
        unmatched ? t("{unmatched} unmatched", { unmatched }) : null,
      ]
        .filter(Boolean)
        .join(", ");
      toast.success(t("Imported {n} title{x}|Imported {n} titles{x}", { n: imported, x: notes ? ` (${notes})` : "" }));
      router.refresh();
      onDone();
    });
  }

  function submitAniList(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    submitListAction(() => importAniListAction(aniUser, includePlanning, logEstimatedTime));
  }

  function submitMalUser(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    submitListAction(() => importMalUserAction(malUser, includePlanning, logEstimatedTime));
  }

  function submitVndb(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    submitListAction(() => importVndbAction(vndbUser, includePlanning, logEstimatedTime));
  }

  function submitLearnNatively(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    submitListAction(() => importLearnNativelyAction(nativelyUser, includePlanning, logEstimatedTime));
  }

  function submitBookmeter(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    submitListAction(() => importBookmeterAction(bookmeterUser, includePlanning, logEstimatedTime));
  }

  async function onMalFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > MAX_BYTES) {
      toast.error(t("File must be under 10 MB."));
      return;
    }
    const text = await file.text();
    startTransition(async () => {
      const res = await importMalXmlAction(text, includePlanning, logEstimatedTime);
      if (!res.ok) {
        toast.error(t(res.error));
        return;
      }
      const { imported, skipped, unmatched, secondsLogged } = res.data;
      const notes = [
        secondsLogged > 0 ? `logged ~${t.duration(secondsLogged)}` : null,
        skipped ? t("{skipped} already in library", { skipped }) : null,
        unmatched ? t("{unmatched} unmatched", { unmatched }) : null,
      ]
        .filter(Boolean)
        .join(", ");
      toast.success(t("Imported {n} title{x}|Imported {n} titles{x}", { n: imported, x: notes ? ` (${notes})` : "" }));
      router.refresh();
      onDone();
    });
  }

  function backfillHours() {
    startTransition(async () => {
      const res = await backfillLibraryHoursAction();
      if (!res.ok) {
        toast.error(t(res.error));
        return;
      }
      if (res.data.sessionsLogged === 0) {
        toast(t("All your completed and active titles already have time logged."));
      } else {
        toast.success(t("Logged ~{time} across {n} title|Logged ~{time} across {n} titles", { time: t.duration(res.data.secondsLogged), n: res.data.sessionsLogged }));
      }
      router.refresh();
      onDone();
    });
  }

  async function onCsvFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > MAX_BYTES) {
      toast.error(t("File must be under 10 MB."));
      return;
    }
    const text = await file.text();
    startTransition(async () => {
      const res = await importSessionsCsvAction(text);
      if (!res.ok) {
        toast.error(t(res.error));
        return;
      }
      const { imported, duplicates, skipped } = res.data;
      const notes = [duplicates ? t("{duplicates} duplicates skipped", { duplicates }) : null, skipped ? t("{skipped} invalid rows skipped", { skipped }) : null]
        .filter(Boolean)
        .join(", ");
      toast.success(t("Imported {n} session{x}|Imported {n} sessions{x}", { n: imported, x: notes ? ` (${notes})` : "" }));
      router.refresh();
      onDone();
    });
  }

  async function onJsonFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > MAX_BYTES) {
      toast.error(t("File must be under 10 MB."));
      return;
    }
    const text = await file.text();
    startTransition(async () => {
      const res = await importJsonBackupAction(text);
      if (!res.ok) {
        toast.error(t(res.error));
        return;
      }
      const { sessions, library, goals, grammar, kanji, duplicates } = res.data;
      const parts = [
        sessions > 0 ? t("{sessions} sessions", { sessions }) : null,
        library > 0 ? t("{library} titles", { library }) : null,
        goals > 0 ? t("{goals} goals", { goals }) : null,
        grammar > 0 ? t("{grammar} grammar points", { grammar }) : null,
        kanji > 0 ? t("{kanji} kanji", { kanji }) : null,
      ].filter(Boolean);
      const summary = parts.length > 0 ? t("Restored {x}", { x: parts.join(", ") }) : t("Nothing new to restore");
      toast.success(`${summary}${duplicates > 0 ? t(" ({duplicates} existing skipped)", { duplicates }) : ""}`);
      router.refresh();
      onDone();
    });
  }

  return (
    <>
      <Tabs defaultValue="backup" className="mt-1">
      <TabsList className="h-auto w-full flex-wrap gap-1">
        <TabsTrigger value="backup" className="flex-1">
          {t("Backup")}
        </TabsTrigger>
        <TabsTrigger value="csv" className="flex-1">
          {t("CSV / Toggl")}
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
          {t("Natively")}
        </TabsTrigger>
        <TabsTrigger value="bookmeter" className="flex-1">
          {t("Bookmeter")}
        </TabsTrigger>
      </TabsList>

      <TabsContent value="backup" className="pt-3">
        <div className="grid gap-4">
          <p className="text-sm text-muted-foreground">
            {rich(t("Upload an <c>immersionlog-export.json</c> file to restore your sessions, library, goals, and grammar/kanji SRS progress. Existing records are kept untouched."), {
              c: (c) => <code className="font-mono text-xs">{c}</code>,
            })}
          </p>
          <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-line-strong px-4 py-7 text-center transition-colors hover:bg-muted/50">
            {pending ? <Loader2 className="size-5 animate-spin text-primary" /> : <FileUp className="size-5 text-muted-foreground" />}
            <span className="text-sm font-medium">{pending ? t("Restoring backup…") : t("Choose .json backup file")}</span>
            <span className="text-xs text-dim">{t("Max 10 MB · Up to 25,000 sessions")}</span>
            <input type="file" accept=".json,application/json" onChange={onJsonFile} disabled={pending} className="sr-only" />
          </label>
        </div>
      </TabsContent>

      <TabsContent value="csv" className="pt-3">
        <div className="grid gap-4">
          <p className="text-sm text-muted-foreground">
            {rich(t("Supports <s>Toggl Track Detailed CSV</s>, <s2>immersionlog exports</s2>, or spreadsheets with <c>date</c> and <c2>duration</c2> / <c3>minutes</c3> columns."), {
              s: (c) => <span className="font-medium text-foreground">{c}</span>,
              s2: (c) => <span className="font-medium text-foreground">{c}</span>,
              c: (c) => <code className="font-mono text-xs">{c}</code>,
              c2: (c) => <code className="font-mono text-xs">{c}</code>,
              c3: (c) => <code className="font-mono text-xs">{c}</code>,
            })}
          </p>
          <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-line-strong px-4 py-7 text-center transition-colors hover:bg-muted/50">
            {pending ? <Loader2 className="size-5 animate-spin text-primary" /> : <FileUp className="size-5 text-muted-foreground" />}
            <span className="text-sm font-medium">{pending ? t("Importing sessions…") : t("Choose .csv file")}</span>
            <span className="text-xs text-dim">{t("Max 10 MB · Up to 25,000 sessions per upload")}</span>
            <input type="file" accept=".csv,text/csv" onChange={onCsvFile} disabled={pending} className="sr-only" />
          </label>
        </div>
      </TabsContent>

      <TabsContent value="anilist" className="pt-3">
        <form onSubmit={submitAniList} className="grid gap-4">
          <div className="grid gap-1.5">
            <Label htmlFor="anilist-username">{t("AniList username")}</Label>
            <Input
              id="anilist-username"
              value={aniUser}
              onChange={(e) => setAniUser(e.target.value)}
              placeholder={t("e.g. mika")}
              required
              disabled={pending}
            />
            <p className="text-xs text-muted-foreground">{t("Imports up to 1,000 anime, manga, and light novels from your public AniList profile.")}</p>
          </div>
          <label className="flex items-center gap-2 text-sm text-muted-foreground">
            <input
              type="checkbox"
              checked={includePlanning}
              onChange={(e) => setIncludePlanning(e.target.checked)}
              disabled={pending}
              className="size-4 rounded border-input accent-primary"
            />
            {t("Include “Planning” entries")}
          </label>
          <EstimatedHoursCheckbox checked={logEstimatedTime} onChange={setLogEstimatedTime} disabled={pending} />
          <Button type="submit" disabled={pending || !aniUser.trim()}>
            {pending ? <Loader2 className="animate-spin" /> : <Upload />}
            {pending ? t("Importing…") : t("Import from AniList")}
          </Button>
        </form>
      </TabsContent>

      <TabsContent value="mal" className="pt-3">
        <div className="grid gap-4">
          <form onSubmit={submitMalUser} className="grid gap-3">
            <div className="grid gap-1.5">
              <Label htmlFor="mal-username">{t("MyAnimeList username")}</Label>
              <Input
                id="mal-username"
                value={malUser}
                onChange={(e) => setMalUser(e.target.value)}
                placeholder={t("e.g. mika")}
                required
                disabled={pending}
              />
              <p className="text-xs text-muted-foreground">{t("Imports anime and manga directly from your public MAL profile.")}</p>
            </div>
            <label className="flex items-center gap-2 text-sm text-muted-foreground">
              <input
                type="checkbox"
                checked={includePlanning}
                onChange={(e) => setIncludePlanning(e.target.checked)}
                disabled={pending}
                className="size-4 rounded border-input accent-primary"
              />
              {t("Include “Plan to Watch / Read” entries")}
            </label>
            <EstimatedHoursCheckbox checked={logEstimatedTime} onChange={setLogEstimatedTime} disabled={pending} />
            <Button type="submit" disabled={pending || !malUser.trim()}>
              {pending ? <Loader2 className="animate-spin" /> : <Upload />}
              {pending ? t("Importing…") : t("Import by MAL username")}
            </Button>
          </form>

          <div className="flex items-center gap-2 text-xs text-dim">
            <span className="h-px flex-1 bg-border" />
            <span>{t("or upload MAL .xml export")}</span>
            <span className="h-px flex-1 bg-border" />
          </div>

          <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-line-strong px-4 py-6 text-center transition-colors hover:bg-muted/50">
            {pending ? <Loader2 className="size-5 animate-spin text-primary" /> : <FileUp className="size-5 text-muted-foreground" />}
            <span className="text-sm font-medium">{pending ? t("Importing MAL list…") : t("Choose MAL .xml file")}</span>
            <span className="text-xs text-dim">{t("Max 10 MB · Up to 1,000 titles")}</span>
            <input type="file" accept=".xml,text/xml,application/xml" onChange={onMalFile} disabled={pending} className="sr-only" />
          </label>
        </div>
      </TabsContent>

      <TabsContent value="vndb" className="pt-3">
        <form onSubmit={submitVndb} className="grid gap-4">
          <div className="grid gap-1.5">
            <Label htmlFor="vndb-username">{t("VNDB username or user ID")}</Label>
            <Input
              id="vndb-username"
              value={vndbUser}
              onChange={(e) => setVndbUser(e.target.value)}
              placeholder={t("e.g. username or u12345")}
              required
              disabled={pending}
            />
            <p className="text-xs text-muted-foreground">{t("Imports up to 1,000 visual novels and votes from your public VNDB list.")}</p>
          </div>
          <label className="flex items-center gap-2 text-sm text-muted-foreground">
            <input
              type="checkbox"
              checked={includePlanning}
              onChange={(e) => setIncludePlanning(e.target.checked)}
              disabled={pending}
              className="size-4 rounded border-input accent-primary"
            />
            {t("Include “Wishlist” entries")}
          </label>
          <EstimatedHoursCheckbox checked={logEstimatedTime} onChange={setLogEstimatedTime} disabled={pending} />
          <Button type="submit" disabled={pending || !vndbUser.trim()}>
            {pending ? <Loader2 className="animate-spin" /> : <Upload />}
            {pending ? t("Importing…") : t("Import from VNDB")}
          </Button>
        </form>
      </TabsContent>

      <TabsContent value="natively" className="pt-3">
        <form onSubmit={submitLearnNatively} className="grid gap-4">
          <div className="grid gap-1.5">
            <Label htmlFor="natively-username">{t("LearnNatively username")}</Label>
            <Input
              id="natively-username"
              value={nativelyUser}
              onChange={(e) => setNativelyUser(e.target.value)}
              placeholder={t("e.g. mika")}
              required
              disabled={pending}
            />
            <p className="text-xs text-muted-foreground">{t("Imports Japanese books, manga, and light novels from your public LearnNatively shelves.")}</p>
          </div>
          <label className="flex items-center gap-2 text-sm text-muted-foreground">
            <input
              type="checkbox"
              checked={includePlanning}
              onChange={(e) => setIncludePlanning(e.target.checked)}
              disabled={pending}
              className="size-4 rounded border-input accent-primary"
            />
            {t("Include “Wish list” entries")}
          </label>
          <EstimatedHoursCheckbox checked={logEstimatedTime} onChange={setLogEstimatedTime} disabled={pending} />
          <Button type="submit" disabled={pending || !nativelyUser.trim()}>
            {pending ? <Loader2 className="animate-spin" /> : <Upload />}
            {pending ? t("Importing…") : t("Import from LearnNatively")}
          </Button>
        </form>
      </TabsContent>

      <TabsContent value="bookmeter" className="pt-3">
        <form onSubmit={submitBookmeter} className="grid gap-4">
          <div className="grid gap-1.5">
            <Label htmlFor="bookmeter-user">{t("Bookmeter (読書メーター) user ID or profile URL")}</Label>
            <Input
              id="bookmeter-user"
              value={bookmeterUser}
              onChange={(e) => setBookmeterUser(e.target.value)}
              placeholder={t("e.g. 123456 or https://bookmeter.com/users/123456")}
              required
              disabled={pending}
            />
            <p className="text-xs text-muted-foreground">{t("Imports reading, finished, and wish-list books from a public Bookmeter profile.")}</p>
          </div>
          <label className="flex items-center gap-2 text-sm text-muted-foreground">
            <input
              type="checkbox"
              checked={includePlanning}
              onChange={(e) => setIncludePlanning(e.target.checked)}
              disabled={pending}
              className="size-4 rounded border-input accent-primary"
            />
            {t("Include “読みたい本” (Planning) shelf")}
          </label>
          <EstimatedHoursCheckbox checked={logEstimatedTime} onChange={setLogEstimatedTime} disabled={pending} />
          <Button type="submit" disabled={pending || !bookmeterUser.trim()}>
            {pending ? <Loader2 className="animate-spin" /> : <Upload />}
            {pending ? t("Importing…") : t("Import from Bookmeter")}
          </Button>
        </form>
      </TabsContent>
    </Tabs>

    <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 text-xs text-muted-foreground">
      <span>{t("Already imported your library without hours?")}</span>
      <Button type="button" variant="outline" size="sm" onClick={backfillHours} disabled={pending}>
        {pending && <Loader2 className="animate-spin" />}
        {t("Estimate hours for unlogged titles")}
      </Button>
    </div>
    </>
  );
}

function EstimatedHoursCheckbox({
  checked,
  onChange,
  disabled,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled: boolean;
}) {
  const t = useT();
  return (
    <label className="flex items-start gap-2 text-sm text-muted-foreground">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        disabled={disabled}
        className="mt-0.5 size-4 rounded border-input accent-primary"
      />
      <span className="grid gap-0.5">
        <span>{t("Log estimated hours for completed & in-progress titles")}</span>
        <span className="text-xs text-dim">
          {t("Adds historical sessions from episodes, VN length, or reading progress without affecting streaks or this month's ranking.")}
        </span>
      </span>
    </label>
  );
}
