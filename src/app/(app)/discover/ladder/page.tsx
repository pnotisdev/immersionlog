import type { Metadata } from "next";
import { getT } from "@/lib/i18n/server";
import { DEFAULT_START } from "@/lib/discover-ladder";
import { getLearnerProfile } from "@/lib/learner-picks";
import { requireUser } from "@/lib/session";
import { DiscoverNav } from "@/components/discover/discover-nav";
import { LadderBuilder } from "@/components/discover/ladder-builder";
import { PageHeader } from "@/components/layout/page-header";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())("Immersion ladder · Discover") };
}

export default async function LadderPage() {
  const t = await getT();
  const user = await requireUser();
  const { level } = await getLearnerProfile(user.id);
  return (
    <div>
      <PageHeader title={t("Immersion ladder")} description={t("Six titles, each a little harder than the last, none of them in your library yet.")} />
      <DiscoverNav active="/discover/ladder" className="mb-6" />
      <LadderBuilder defaultStart={Math.round((level ?? DEFAULT_START) * 10) / 10} hasLevel={level != null} />
    </div>
  );
}
