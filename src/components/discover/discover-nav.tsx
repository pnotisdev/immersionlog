import { getT } from "@/lib/i18n/server";
import { TabLinks } from "@/components/layout/tab-links";
import { CATALOG_MEDIA, MEDIUM_LABELS } from "@/lib/discover-filters";

/** The explorers, as one row of pills shared by every Discover page. */
export async function DiscoverNav({ active, className }: { active: string; className?: string }) {
  const t = await getT();
  return (
    <TabLinks
      tabs={[
        { href: "/discover", label: t("For you") },
        ...CATALOG_MEDIA.map((m) => ({ href: `/discover/${m}`, label: t(MEDIUM_LABELS[m]) })),
        { href: "/discover/youtube", label: t("YouTubers") },
        { href: "/lists", label: t("Community lists") },
        { href: "/discover/ladder", label: t("Immersion ladder") },
      ]}
      active={active}
      variant="pill"
      className={className}
    />
  );
}
