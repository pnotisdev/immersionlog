"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { toast } from "sonner";
import { updateLanguage } from "@/actions/account";
import { LOCALE_NAMES, LOCALES, type Locale } from "@/lib/i18n";
import { useT } from "@/lib/i18n/client";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

/** The interface language. Saves on selection, like the avatar and banner. */
export function LanguageField({ current }: { current: Locale }) {
  const router = useRouter();
  const t = useT();
  const [pending, startTransition] = useTransition();

  function choose(next: Locale) {
    if (next === current) return;
    startTransition(async () => {
      const res = await updateLanguage(next);
      if (!res.ok) toast.error(t(res.error));
      else router.refresh();
    });
  }

  return (
    <div className="grid gap-1.5">
      <Select value={current} onValueChange={(v) => v && choose(v as Locale)} disabled={pending}>
        <SelectTrigger aria-label={t("Language")} className="w-56">
          <SelectValue>{(v: Locale) => LOCALE_NAMES[v]}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          {LOCALES.map((l) => (
            <SelectItem key={l} value={l} lang={l}>
              {LOCALE_NAMES[l]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <p className="text-xs text-muted-foreground">
        {t("Covers the app itself. The public pages (guide, tools, grammar course), emails and grammar explanations are still in English.")}
      </p>
    </div>
  );
}
