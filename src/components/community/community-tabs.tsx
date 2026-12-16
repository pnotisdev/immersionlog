import { getT } from "@/lib/i18n/server";
import { TabLinks } from "@/components/layout/tab-links";

const TABS = [
  { href: "/community", label: "Activity" },
  { href: "/community/journal", label: "posts::Journal" },
  { href: "/ranking", label: "Leaderboard" },
  { href: "/members", label: "Members" },
  { href: "/clubs", label: "Clubs" },
];

/** One sub-navigation shared by every community page, so they read as one section. */
export async function CommunityTabs({ active }: { active: string }) {
  const t = await getT();
  return <TabLinks tabs={TABS.map((tab) => ({ ...tab, label: t(tab.label) }))} active={active} />;
}
