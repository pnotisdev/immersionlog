import "server-only";
import type { RecentPick, TrackerData } from "@/components/tracker/types";
import { MEDIA_TYPE_META } from "./media";
import { getLibrary, getRecentSessions } from "./queries";
import { getLibraryPicks } from "./view-models";

/**
 * The entry bar's data: the library (for picking) and the last few distinct things
 * logged (offered first, so "the same as yesterday" is one click). Free-text labels
 * count as distinct things too — "NHK Easy" logged every morning should be one click
 * as much as a library title is. Active library entries also populate the visual
 * "Jump back in" shelf if the user has fewer than 6 recently logged titles.
 */
export async function getTrackerData(userId: string, tz: string): Promise<TrackerData> {
  const [entries, libraryRows, sessions] = await Promise.all([
    getLibraryPicks(userId),
    getLibrary(userId),
    getRecentSessions(userId, 60),
  ]);
  const libByItem = new Map(libraryRows.map((r) => [r.mediaItemId, r]));
  const recent: RecentPick[] = [];
  const seen = new Set<string>();

  for (const s of sessions) {
    const key = s.mediaItemId ?? `label:${s.mediaType}:${(s.label ?? "").toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const pick = s.mediaItemId ? entries.find((e) => e.mediaItemId === s.mediaItemId) : undefined;
    const lib = s.mediaItemId ? libByItem.get(s.mediaItemId) : undefined;
    recent.push({
      key,
      mediaItemId: s.mediaItemId,
      slug: s.mediaItem?.slug ?? null,
      mediaType: s.mediaType,
      label: s.mediaItemId ? null : s.label,
      title: s.mediaItem?.title ?? s.label ?? MEDIA_TYPE_META[s.mediaType].label,
      coverUrl: s.mediaItem?.coverUrl ?? null,
      progressUnit: pick?.progressUnit ?? s.mediaItem?.totalUnit ?? MEDIA_TYPE_META[s.mediaType].defaultUnit,
      progress: lib?.progress,
      totalAmount: s.mediaItem?.totalAmount ?? null,
      totalUnit: s.mediaItem?.totalUnit ?? null,
      status: lib?.status,
    });
    if (recent.length >= 6) break;
  }

  // Fill remaining slots with active library items not logged recently so Jump Back In stays rich.
  if (recent.length < 6) {
    for (const r of libraryRows) {
      if (r.status !== "active") continue;
      if (seen.has(r.mediaItemId)) continue;
      seen.add(r.mediaItemId);
      recent.push({
        key: r.mediaItemId,
        mediaItemId: r.mediaItemId,
        slug: r.mediaItem.slug,
        mediaType: r.mediaItem.type,
        label: null,
        title: r.mediaItem.title,
        coverUrl: r.mediaItem.coverUrl,
        progressUnit: r.progressUnit ?? r.mediaItem.totalUnit ?? MEDIA_TYPE_META[r.mediaItem.type].defaultUnit,
        progress: r.progress,
        totalAmount: r.mediaItem.totalAmount,
        totalUnit: r.mediaItem.totalUnit,
        status: r.status,
      });
      if (recent.length >= 6) break;
    }
  }

  return { entries, recent, defaultType: sessions[0]?.mediaType ?? "anime", tz };
}
