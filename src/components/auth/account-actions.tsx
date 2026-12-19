"use client";

import { useRouter } from "next/navigation";
import { useState, useSyncExternalStore, useTransition, type FormEvent } from "react";
import { Download, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { useT } from "@/lib/i18n/client";
import { rich } from "@/lib/i18n/rich";
import { authClient } from "@/lib/auth-client";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/** Fetches `url` and saves the response as `filename` — shared by every export button below. */
async function downloadFile(url: string, filename: string): Promise<boolean> {
  const res = await fetch(url);
  if (!res.ok) return false;
  const blob = await res.blob();
  const objectUrl = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = objectUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(objectUrl);
  return true;
}

const BACKUP_KEY = "il-last-backup-at";
const BACKUP_EVENT = "il-backup-updated";

function subscribeLastBackup(cb: () => void) {
  window.addEventListener("storage", cb);
  window.addEventListener(BACKUP_EVENT, cb);
  return () => {
    window.removeEventListener("storage", cb);
    window.removeEventListener(BACKUP_EVENT, cb);
  };
}

function readLastBackup(): string | null {
  try {
    return localStorage.getItem(BACKUP_KEY);
  } catch {
    return null;
  }
}

/** Downloads the signed-in user's own data as a JSON file. */
export function ExportDataButton() {
  const t = useT();
  const [pending, setPending] = useState(false);
  const lastBackup = useSyncExternalStore(subscribeLastBackup, readLastBackup, () => null);

  async function download() {
    setPending(true);
    try {
      if (!(await downloadFile("/api/account/export", "immersionlog-export.json"))) {
        toast.error(t("Could not export your data"));
      } else {
        const now = new Date().toISOString();
        try {
          localStorage.setItem(BACKUP_KEY, now);
          window.dispatchEvent(new Event(BACKUP_EVENT));
        } catch {
          /* ignore */
        }
      }
    } catch {
      toast.error(t("Could not export your data"));
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="grid gap-1.5">
      <Button type="button" variant="outline" onClick={download} disabled={pending}>
        {pending ? <Loader2 className="animate-spin" /> : <Download />}
        {pending ? t("Preparing…") : t("Download full backup (JSON)")}
      </Button>
      {lastBackup && (
        <p className="text-xs text-dim">
          {t("Last local backup on this browser: {x}", { x: new Date(lastBackup).toLocaleDateString(t.locale, { year: "numeric", month: "short", day: "numeric" }) })}
        </p>
      )}
    </div>
  );
}

const CSV_EXPORTS = [
  { key: "sessions", label: "Sessions CSV", url: "/api/account/export/sessions.csv", file: "immersionlog-sessions.csv" },
  { key: "library", label: "Library CSV", url: "/api/account/export/library.csv", file: "immersionlog-library.csv" },
  { key: "milestones", label: "Milestones CSV", url: "/api/account/export/milestones.csv", file: "immersionlog-milestones.csv" },
  // For Obsidian, Notion or a notes file.
  { key: "library-md", label: "Library Markdown", url: "/api/account/export/library.md", file: "immersionlog-library.md" },
  { key: "lists-md", label: "Lists Markdown", url: "/api/account/export/lists.md", file: "immersionlog-lists.md" },
] as const;

/** One CSV per category, same download mechanics as ExportDataButton — see src/lib/csv.ts for the format. */
export function CsvExportButtons() {
  const t = useT();
  const [pending, setPending] = useState<string | null>(null);

  async function download(key: string, url: string, filename: string) {
    setPending(key);
    try {
      if (!(await downloadFile(url, filename))) toast.error(t("Could not export that file"));
    } catch {
      toast.error(t("Could not export that file"));
    } finally {
      setPending(null);
    }
  }

  return (
    <div className="flex flex-wrap gap-2">
      {CSV_EXPORTS.map((e) => (
        <Button
          key={e.key}
          type="button"
          variant="outline"
          size="sm"
          onClick={() => download(e.key, e.url, e.file)}
          disabled={pending !== null}
        >
          {pending === e.key ? <Loader2 className="animate-spin" /> : <Download />}
          {t(e.label)}
        </Button>
      ))}
    </div>
  );
}

const CONFIRM_PHRASE = "DELETE";

/** Confirm-before-destructive-action dialog: requires the account password and typing DELETE. */
export function DeleteAccountDialog({ hasPassword = true }: { hasPassword?: boolean }) {
  const t = useT();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [confirmText, setConfirmText] = useState("");
  const [pending, startTransition] = useTransition();

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const password = String(new FormData(e.currentTarget).get("password") ?? "");
    if (confirmText !== CONFIRM_PHRASE) {
      toast.error(t("Type {CONFIRMPHRASE} to confirm", { CONFIRMPHRASE: CONFIRM_PHRASE }));
      return;
    }
    startTransition(async () => {
      // Google-only accounts have no password; Better Auth then relies on the session
      // being fresh, so they may need to sign in again if it's older than a day.
      const res = await authClient.deleteUser(hasPassword ? { password } : {});
      if (res.error) {
        toast.error(t(res.error.message ?? "Could not delete account"));
        return;
      }
      toast.success(t("Your account has been deleted"));
      setOpen(false);
      router.push("/");
      router.refresh();
    });
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setConfirmText("");
      }}
    >
      <DialogTrigger render={<Button type="button" variant="destructive" />}>{t("Delete my account")}</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("Delete your account")}</DialogTitle>
          <DialogDescription>
            {t("This permanently deletes your profile, immersion sessions, library, goals, follows and club memberships. This cannot be undone. If you own a club with other members, ownership is transferred to the longest-standing member instead of deleting the club for everyone.")}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="grid gap-3">
          {hasPassword && (
            <div className="grid gap-1.5">
              <Label htmlFor="delete-password">{t("Current password")}</Label>
              <Input id="delete-password" name="password" type="password" autoComplete="current-password" required />
            </div>
          )}
          <div className="grid gap-1.5">
            <Label htmlFor="delete-confirm">
              {rich(t("Type <s>{CONFIRMPHRASE}</s> to confirm", { CONFIRMPHRASE: CONFIRM_PHRASE }), {
                s: (c) => <span className="font-mono font-semibold">{c}</span>,
              })}
            </Label>
            <Input
              id="delete-confirm"
              value={confirmText}
              onChange={(e) => setConfirmText(e.target.value)}
              autoComplete="off"
              required
            />
          </div>
          <DialogFooter showCloseButton>
            <Button type="submit" variant="destructive" disabled={pending || confirmText !== CONFIRM_PHRASE}>
              {pending ? t("Deleting…") : t("Permanently delete my account")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
