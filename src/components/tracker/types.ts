import type { EntryStatus, MediaType, Unit } from "@/db/schema";
import type { LibraryPick } from "@/components/library/types";

/** Something logged recently, offered first when the entry bar opens. */
export interface RecentPick {
  key: string;
  mediaItemId: string | null;
  slug?: string | null;
  mediaType: MediaType;
  /** Free-text label for sessions that aren't a library item. */
  label: string | null;
  title: string;
  titleNative?: string | null;
  coverUrl: string | null;
  progressUnit: Unit | null;
  progress?: number;
  totalAmount?: number | null;
  totalUnit?: Unit | null;
  status?: EntryStatus;
}

/** Everything the entry bar needs to offer suggestions and pick sensible defaults. */
export interface TrackerData {
  entries: LibraryPick[];
  recent: RecentPick[];
  /** Active ongoing series (excludes one-off YouTube videos) for the "Currently immersing" shelf. */
  ongoing: RecentPick[];
  /** The type of the most recent session: what a new free-text entry starts as. */
  defaultType: MediaType;
  /** How long the last session ran, by RecentPick key: what picking that title again fills in. */
  lastDurations?: Record<string, number>;
  tz: string;
}
