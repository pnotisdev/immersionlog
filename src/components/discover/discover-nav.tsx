import { TabLinks } from "@/components/layout/tab-links";
import { CATALOG_MEDIA, MEDIUM_LABELS } from "@/lib/discover-filters";

/** The explorers, as one row of pills shared by every Discover page. */
export function DiscoverNav({ active, className }: { active: string; className?: string }) {
  return (
    <TabLinks
      tabs={[
        { href: "/discover", label: "For you" },
        ...CATALOG_MEDIA.map((m) => ({ href: `/discover/${m}`, label: MEDIUM_LABELS[m] })),
        { href: "/discover/youtube", label: "YouTubers" },
        { href: "/lists", label: "Community lists" },
        { href: "/discover/ladder", label: "Immersion ladder" },
      ]}
      active={active}
      variant="pill"
      className={className}
    />
  );
}
