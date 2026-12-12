import type { MediaType, Unit } from "@/db/schema";
import type { LibraryPick } from "@/components/library/types";

/** Something logged recently, offered first when the entry bar opens. */
export interface RecentPick {
  key: string;
  mediaItemId: string | null;
  mediaType: MediaType;
  /** Free-text label for sessions that aren't a library item. */
  label: string | null;
  title: string;
  coverUrl: string | null;
  progressUnit: Unit | null;
}

/** Everything the entry bar needs to offer suggestions and pick sensible defaults. */
export interface TrackerData {
  entries: LibraryPick[];
  recent: RecentPick[];
  /** The type of the most recent session: what a new free-text entry starts as. */
  defaultType: MediaType;
  tz: string;
}
