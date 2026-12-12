import "server-only";
import type { RecentPick, TrackerData } from "@/components/tracker/types";
import { MEDIA_TYPE_META } from "./media";
import { getRecentSessions } from "./queries";
import { getLibraryPicks } from "./view-models";

/**
 * The entry bar's data: the library (for picking) and the last few distinct things
 * logged (offered first, so "the same as yesterday" is one click). Free-text labels
 * count as distinct things too — "NHK Easy" logged every morning should be one click
 * as much as a library title is.
 */
export async function getTrackerData(userId: string, tz: string): Promise<TrackerData> {
  const [entries, sessions] = await Promise.all([getLibraryPicks(userId), getRecentSessions(userId, 60)]);
  const recent: RecentPick[] = [];
  const seen = new Set<string>();
  for (const s of sessions) {
    const key = s.mediaItemId ?? `label:${s.mediaType}:${(s.label ?? "").toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const pick = s.mediaItemId ? entries.find((e) => e.mediaItemId === s.mediaItemId) : undefined;
    recent.push({
      key,
      mediaItemId: s.mediaItemId,
      mediaType: s.mediaType,
      label: s.mediaItemId ? null : s.label,
      title: s.mediaItem?.title ?? s.label ?? MEDIA_TYPE_META[s.mediaType].label,
      coverUrl: s.mediaItem?.coverUrl ?? null,
      progressUnit: pick?.progressUnit ?? s.mediaItem?.totalUnit ?? MEDIA_TYPE_META[s.mediaType].defaultUnit,
    });
    if (recent.length >= 6) break;
  }
  return { entries, recent, defaultType: sessions[0]?.mediaType ?? "anime", tz };
}
