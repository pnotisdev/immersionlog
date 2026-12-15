import { formatNumber } from "@/lib/format";
import { requireUser } from "@/lib/session";
import { getYouTubeDiscoveryData } from "@/lib/youtube-discovery";
import { DiscoverNav } from "@/components/discover/discover-nav";
import { YouTubeDirectory } from "@/components/discover/youtube-directory";
import { PageHeader } from "@/components/layout/page-header";

export const metadata = { title: "YouTubers · Discover" };

export default async function DiscoverYouTubePage() {
  const user = await requireUser();
  const { channels, community, owned, totalVideos } = await getYouTubeDiscoveryData(user.id);

  return (
    <div className="grid gap-6">
      <div>
        <PageHeader
          title="Japanese YouTubers & video difficulty"
          description={`${channels.length} creators and ${formatNumber(totalVideos)} indexed Japanese videos rated by vocabulary difficulty and speech speed (mora/min).`}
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
