import type { Metadata } from "next";
import { getT } from "@/lib/i18n/server";
import { requireUser } from "@/lib/session";
import { getYouTubeDiscoveryData } from "@/lib/youtube-discovery";
import { DiscoverNav } from "@/components/discover/discover-nav";
import { YouTubeDirectory } from "@/components/discover/youtube-directory";
import { PageHeader } from "@/components/layout/page-header";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())("YouTubers · Discover") };
}

export default async function DiscoverYouTubePage() {
  const t = await getT();
  const user = await requireUser();
  const { channels, community, owned, totalVideos } = t.titles(await getYouTubeDiscoveryData(user.id));

  return (
    <div className="grid gap-6">
      <div>
        <PageHeader
          title={t("Japanese YouTubers & video difficulty")}
          description={t("{n} creators and {totalVideos} indexed Japanese videos rated by vocabulary difficulty and speech speed (mora/min).", { n: channels.length, totalVideos })}
        />

        <DiscoverNav active="/discover/youtube" className="mt-4" />
      </div>

      <YouTubeDirectory
        channels={channels}
        community={community}
        ownedSourceKeys={[...owned.sourceKeys]}
      />
    </div>
  );
}
