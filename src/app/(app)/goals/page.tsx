import Link from "next/link";
import { getSeasonalBingo } from "@/lib/bingo-queries";
import { getGoalsWithProgress } from "@/lib/queries";
import { getSiteUrl } from "@/lib/site";
import { requireUser } from "@/lib/session";
import { SeasonalBingo } from "@/components/community/seasonal-bingo";
import { GoalMenu, NewGoalButton, StarterGoalCards } from "@/components/goals/goal-actions";
import { GoalCard } from "@/components/goals/goal-card";
import { PageHeader } from "@/components/layout/page-header";

export const metadata = { title: "Goals" };

export default async function GoalsPage() {
  const user = await requireUser();
  const tz = user.timezone ?? "UTC";
  const [goals, bingo] = await Promise.all([
    getGoalsWithProgress(user.id, tz),
    getSeasonalBingo(user.id, tz),
  ]);

  const active = goals
    .filter((g) => g.isActive)
    .sort((a, b) => {
      const aDone = a.current >= a.target ? 1 : 0;
      const bDone = b.current >= b.target ? 1 : 0;
      if (aDone !== bDone) return aDone - bDone;
      return a.endDate.localeCompare(b.endDate);
    });
  const upcoming = goals
    .filter((g) => !g.isActive && !g.isPast)
    .sort((a, b) => a.startDate.localeCompare(b.startDate));
  const past = goals
    .filter((g) => g.isPast)
    .sort((a, b) => b.endDate.localeCompare(a.endDate));

  const section = (title: string, list: typeof goals) =>
    list.length > 0 && (
      <section>
        <h2 className="mb-3 text-sm font-medium text-muted-foreground">
          {title} ({list.length})
        </h2>
        <div className="grid gap-3 md:grid-cols-2">
          {list.map((g) => (
            <GoalCard
              key={g.id}
              goal={g}
              linkTitle={false}
              actions={
                <GoalMenu
                  goalId={g.id}
                  initial={{
                    title: g.title,
                    metric: g.metric,
                    mediaType: g.mediaType,
                    target: g.target,
                    startDate: g.startDate,
                    endDate: g.endDate,
                  }}
                />
              }
            />
          ))}
        </div>
      </section>
    );

  return (
    <div>
      <PageHeader
        title="Goals"
        description={
          <>
            Hours or native units, for everything or one media type, over any period.{" "}
            <Link href="/guide#realistic-goals" className="text-primary underline underline-offset-3">
              Goal ideas in the guide →
            </Link>
          </>
        }
        actions={<NewGoalButton />}
      />
      {goals.length === 0 ? (
        <div className="grid gap-5 rounded-lg border border-dashed p-6 sm:p-8">
          <div className="text-center">
            <p className="font-medium text-foreground">No goals yet</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Pick a realistic starting target below, or create a custom one.{" "}
              <Link href="/guide#realistic-goals" className="text-primary underline underline-offset-3">
                See how to size a goal →
              </Link>
            </p>
          </div>
          <StarterGoalCards />
        </div>
      ) : (
        <div className="grid gap-8">
          {section("Active", active)}
          {section("Upcoming", upcoming)}
          {section("Past", past)}
        </div>
      )}

      <div className="mt-10">
        <SeasonalBingo bingo={bingo} username={user.username ?? null} siteUrl={getSiteUrl()} />
      </div>
    </div>
  );
}
