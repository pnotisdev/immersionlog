import "server-only";
import type { RecentPick, TrackerData } from "@/components/tracker/types";
import { isOneOffYouTubeVideo, MEDIA_TYPE_META } from "./media";
import { getLibrary, getRecentSessions } from "./queries";
import { getLibraryPicks } from "./view-models";

/**
 * The entry bar's data: the library (for picking), the last few distinct things
 * logged (offered first inside WhatPicker), and `ongoing` — strictly active ongoing
 * series (never one-off YouTube videos) for the "Currently immersing" shelf.
 */
export async function getTrackerData(userId: string, tz: string, library = getLibrary(userId)): Promise<TrackerData> {
  const [entries, libraryRows, sessions] = await Promise.all([
    getLibraryPicks(userId, library),
    library,
    getRecentSessions(userId, 60),
  ]);
  const libByItem = new Map(libraryRows.map((r) => [r.mediaItemId, r]));
  const recent: RecentPick[] = [];
  const seenRecent = new Set<string>();
  const ongoing: RecentPick[] = [];
  const seenOngoing = new Set<string>();
  const lastDurations: Record<string, number> = {};

  for (const s of sessions) {
    const key = s.mediaItemId ?? `label:${s.mediaType}:${(s.label ?? "").toLowerCase()}`;
    // Sessions come newest first, so the first one seen is the last one logged.
    if (!(key in lastDurations)) lastDurations[key] = s.durationSeconds;
    const pick = s.mediaItemId ? entries.find((e) => e.mediaItemId === s.mediaItemId) : undefined;
    const lib = s.mediaItemId ? libByItem.get(s.mediaItemId) : undefined;
    const itemView: RecentPick = {
      key,
      mediaItemId: s.mediaItemId,
      slug: s.mediaItem?.slug ?? null,
      mediaType: s.mediaType,
      label: s.mediaItemId ? null : s.label,
      title: s.mediaItem?.title ?? s.label ?? MEDIA_TYPE_META[s.mediaType].label,
      titleNative: s.mediaItem?.titleNative ?? null,
      coverUrl: s.mediaItem?.coverUrl ?? null,
      progressUnit: pick?.progressUnit ?? s.mediaItem?.totalUnit ?? MEDIA_TYPE_META[s.mediaType].defaultUnit,
      progress: lib?.progress,
      totalAmount: s.mediaItem?.totalAmount ?? null,
      totalUnit: s.mediaItem?.totalUnit ?? null,
      status: lib?.status,
    };

    if (!seenRecent.has(key) && recent.length < 6) {
      seenRecent.add(key);
      recent.push(itemView);
    }

    if (
      s.mediaItem &&
      lib?.status === "active" &&
      !isOneOffYouTubeVideo(s.mediaItem) &&
      !seenOngoing.has(s.mediaItem.id) &&
      ongoing.length < 12
    ) {
      seenOngoing.add(s.mediaItem.id);
      ongoing.push(itemView);
    }
  }

  // Fill remaining recent slots with active library items not logged recently.
  if (recent.length < 6) {
    for (const r of libraryRows) {
      if (r.status !== "active" || seenRecent.has(r.mediaItemId)) continue;
      seenRecent.add(r.mediaItemId);
      recent.push({
        key: r.mediaItemId,
        mediaItemId: r.mediaItemId,
        slug: r.mediaItem.slug,
        mediaType: r.mediaItem.type,
        label: null,
        title: r.mediaItem.title,
        titleNative: r.mediaItem.titleNative,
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

  // Fill `ongoing` with remaining active ongoing series (excluding one-off YouTube videos).
  if (ongoing.length < 12) {
    for (const r of libraryRows) {
      if (r.status !== "active" || seenOngoing.has(r.mediaItemId) || isOneOffYouTubeVideo(r.mediaItem)) continue;
      seenOngoing.add(r.mediaItemId);
      ongoing.push({
        key: r.mediaItemId,
        mediaItemId: r.mediaItemId,
        slug: r.mediaItem.slug,
        mediaType: r.mediaItem.type,
        label: null,
        title: r.mediaItem.title,
        titleNative: r.mediaItem.titleNative,
        coverUrl: r.mediaItem.coverUrl,
        progressUnit: r.progressUnit ?? r.mediaItem.totalUnit ?? MEDIA_TYPE_META[r.mediaItem.type].defaultUnit,
        progress: r.progress,
        totalAmount: r.mediaItem.totalAmount,
        totalUnit: r.mediaItem.totalUnit,
        status: r.status,
      });
      if (ongoing.length >= 12) break;
    }
  }

  return { entries, recent, ongoing, defaultType: sessions[0]?.mediaType ?? "anime", lastDurations, tz };
}
