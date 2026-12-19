import Link from "next/link";
import { requireUser } from "@/lib/session";
import { getT } from "@/lib/i18n/server";
import { getWordHistory, getWordLists } from "@/lib/vocabulary-queries";
import { dayKey, presetRange } from "@/lib/dates";
import { WordExplorer } from "@/components/reports/word-explorer";

export default async function VocabularyPage() {
  const user = await requireUser();
  const t = await getT();
  const tz = user.timezone ?? "UTC";
  const [history, lists] = await Promise.all([getWordHistory(user.id), getWordLists(user.id)]);
  const month = presetRange("month", tz).from;
  const recent = history.filter((w) => new Date(w.first) >= month).length;
  return (
    <div className="grid gap-5">
      <div className="flex items-center justify-between text-sm text-primary">
        <Link href="/stats#listening">← {t("Listening progress")}</Link>
        <Link href="/discover#vocabulary">{t("Find videos")} →</Link>
      </div>
      <div>
        <h1 className="text-2xl font-semibold">{t("Vocabulary exposure")}</h1>
        <p className="text-sm text-muted-foreground">
          {t("{total} distinct forms · {recent} first encountered this month", { total: history.length, recent })}
        </p>
      </div>
      <WordExplorer
        lists={lists}
        words={history.map((w) => ({ ...w, first: dayKey(new Date(w.first), tz), last: dayKey(new Date(w.last), tz) }))}
      />
    </div>
  );
}
