"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Settings } from "lucide-react";
import { toast } from "sonner";
import { updateKanjiSettings } from "@/actions/kanji";
import { useT } from "@/lib/i18n/client";
import { KANJI_LIMITS, type KanjiSettingsValues } from "@/lib/kanji/settings";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/** Pace, out of the page until wanted: it's set once and rarely touched. */
export function KanjiSettingsDialog({ initial }: { initial: KanjiSettingsValues }) {
  const t = useT();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [values, setValues] = useState(initial);
  const [pending, startTransition] = useTransition();

  function save(e: React.FormEvent) {
    e.preventDefault();
    startTransition(async () => {
      const res = await updateKanjiSettings(values);
      if (!res.ok) return void toast.error(t(res.error));
      toast.success(t("Kanji settings saved"));
      router.refresh();
      setOpen(false);
    });
  }

  const { dailyNewLimit, reviewBatchSize } = KANJI_LIMITS;
  return (
    <>
      <Button size="lg" variant="outline" onClick={() => setOpen(true)} aria-label={t("Kanji settings")}>
        <Settings className="size-4" aria-hidden />
        <span className="hidden sm:inline">{t("Settings")}</span>
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("Kanji settings")}</DialogTitle>
            <DialogDescription>{t("Pace")}</DialogDescription>
          </DialogHeader>
          <form onSubmit={save} className="grid gap-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="grid gap-1.5">
                <Label htmlFor="k-new">{t("New kanji a day")}</Label>
                <Input id="k-new" type="number" inputMode="numeric" min={dailyNewLimit.min} max={dailyNewLimit.max} value={values.dailyNewLimit} onChange={(e) => setValues({ ...values, dailyNewLimit: Number(e.target.value) })} />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="k-batch">{t("Reviews per session")}</Label>
                <Input id="k-batch" type="number" inputMode="numeric" min={reviewBatchSize.min} max={reviewBatchSize.max} value={values.reviewBatchSize} onChange={(e) => setValues({ ...values, reviewBatchSize: Number(e.target.value) })} />
              </div>
            </div>
            <div>
              <Button type="submit" disabled={pending}>
                {pending ? t("Saving…") : t("Save")}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
