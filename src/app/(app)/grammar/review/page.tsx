import type { Metadata } from "next";
import Link from "next/link";
import { getT } from "@/lib/i18n/server";
import { getGrammarOverview, getReviewQueue } from "@/lib/grammar-queries";
import { requireUser } from "@/lib/session";
import { EmptyState } from "@/components/layout/empty-state";
import { GrammarExplanation } from "@/components/grammar/explanation";
import { ReviewSession } from "@/components/grammar/review-session";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())("Grammar reviews") };
}

export default async function ReviewPage() {
  const t = await getT();
  const user = await requireUser();
  const tz = user.timezone ?? "UTC";
  const now = new Date();
  const overview = await getGrammarOverview(user.id, tz, now);
  const { cards, dueTotal } = await getReviewQueue(user.id, overview.settings.reviewBatchSize, now);

  if (cards.length === 0) {
    return (
      <EmptyState
        title={overview.nextDueAt ? t("Nothing due. The next review comes up {x}.", { x: t.dueIn(overview.nextDueAt, now) }) : t("Nothing to review yet.")}
        action={
          <Link href={overview.newAvailable > 0 ? "/grammar/learn" : "/grammar"} className="text-meta text-primary hover:underline">
            {overview.newAvailable > 0 ? t("Learn new points") : t("Back to Grammar")}
          </Link>
        }
      />
    );
  }

  return (
    <ReviewSession
      // A fresh queue remounts the session instead of reusing a finished one's state.
      key={now.getTime()}
      cards={cards}
      dueTotal={dueTotal}
      upcoming={overview.nextDueAt?.toISOString() ?? null}
      settings={overview.settings}
      tz={tz}
      explanations={Object.fromEntries(cards.map((c) => [c.pointId, <GrammarExplanation key={c.pointId} markdown={c.explanation} />]))}
    />
  );
}
