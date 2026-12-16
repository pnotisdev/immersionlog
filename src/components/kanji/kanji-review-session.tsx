"use client";

import Link from "next/link";
import { useState } from "react";
import { useT } from "@/lib/i18n/client";
import type { Kanji } from "@/lib/kanji/readings";
import { Button } from "@/components/ui/button";
import { KanjiQuiz } from "./kanji-quiz";

/** Due kanji, oldest first. Each one is graded on the server as it's answered. */
export function KanjiReviewSession({ kanji, moreDue }: { kanji: Kanji[]; moreDue: boolean }) {
  const t = useT();
  const [done, setDone] = useState<{ cards: number; firstTryRight: number } | null>(null);

  if (!done) return <KanjiQuiz kanji={kanji} submit onDone={setDone} />;
  const pct = Math.round((done.firstTryRight / Math.max(1, done.cards)) * 100);
  return (
    <div className="mx-auto grid max-w-md gap-4 py-8 text-center">
      <p className="text-h2 font-semibold">{t("Session done")}</p>
      <p className="text-sm text-muted-foreground">
        {t("{firstTryRight} of {cards} right first time ({pct}%).", { firstTryRight: done.firstTryRight, cards: done.cards, pct })}
      </p>
      <div className="flex flex-wrap justify-center gap-2">
        <Button nativeButton={false} render={<Link href="/kanji" />}>
          {t("Back to Kanji")}
        </Button>
        {moreDue && (
          <Button variant="outline" nativeButton={false} render={<Link href="/kanji/review" prefetch={false} />}>
            {t("More reviews")}
          </Button>
        )}
      </div>
    </div>
  );
}
