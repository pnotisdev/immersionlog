import type { MediaType, Unit } from "@/db/schema";
import { MEDIA_TYPE_META, unitLabel } from "@/lib/media";
import { compactTitle } from "@/lib/sources/jiten-deck";
import { formatCompact, formatNumber, pluralize } from "./format";

/**
 * "What did I watch and read in this period": a range's sessions as one section per media
 * type, most time first, each listing its titles. YouTube goes by channel, since a month of
 * it is a hundred videos but only a handful of channels. Pure, so it can be tested.
 */

export interface PeriodSession {
  durationSeconds: number;
  mediaType: MediaType;
  mediaItemId: string | null;
  slug: string | null;
  title: string | null;
  label: string | null;
  coverUrl: string | null;
  /** Wide key art, when the source has it. */
  bannerUrl?: string | null;
  amount: number | null;
  amountUnit: Unit | null;
  /** The item's metadata, for a YouTube video's channel. */
  metadata: Record<string, unknown> | null;
}

export interface PeriodTitle {
  key: string;
  title: string;
  mediaItemId: string | null;
  slug: string | null;
  coverUrl: string | null;
  bannerUrl: string | null;
  seconds: number;
  /** "4 episodes", or "3 sessions" when no amount was logged. */
  detail: string;
  /** The same, unformatted: what was logged in `unit`, or else how many sessions. */
  amount: number | null;
  unit: Unit | null;
  sessions: number;
  /** Finished within the period. */
  finished: boolean;
}

export interface PeriodChannel {
  key: string;
  name: string;
  url: string | null;
  coverUrl: string | null;
  seconds: number;
  videos: PeriodTitle[];
}

export interface PeriodSection {
  type: MediaType;
  label: string;
  seconds: number;
  titles: PeriodTitle[];
  /** YouTube only. Its `titles` are then the videos whose channel isn't known. */
  channels: PeriodChannel[];
  /** Time logged without a title or label. */
  untitledSeconds: number;
}

const PLURAL: Partial<Record<MediaType, string>> = {
  light_novel: "Light novels",
  visual_novel: "Visual novels",
  movie: "Movies",
  book: "Books",
  graded_reader: "Graded readers",
  podcast: "Podcasts",
  drama_cd: "Drama CDs",
  game: "Games",
  vrchat: "VRChat",
};

const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);

/** "Name（English）" and "Name" are the same channel. */
const channelKey = (name: string) => {
  const bare = name.normalize("NFKC").replace(/\s*\([^)]{1,40}\)\s*$/, "").trim();
  return compactTitle(bare) || name.toLowerCase();
};

const youtubeUrl = (v: unknown) => {
  const url = text(v);
  return url && /^https:\/\/(www\.)?youtube\.com\//.test(url) ? url : null;
};

function channelOf(s: PeriodSession): { name: string; url: string | null } | null {
  const name = text(s.metadata?.channel);
  if (!name) return null;
  const id = text(s.metadata?.channelId);
  return { name, url: youtubeUrl(s.metadata?.channelUrl) ?? (id && /^UC[\w-]{20,30}$/.test(id) ? `https://www.youtube.com/channel/${id}` : null) };
}

const byTime = (a: { seconds: number }, b: { seconds: number }) => b.seconds - a.seconds;

function titlesOf(sessions: PeriodSession[], finished: Set<string>): PeriodTitle[] {
  const groups = new Map<string, PeriodSession[]>();
  for (const s of sessions) {
    const key = s.mediaItemId ?? `label:${s.label!.trim().toLowerCase()}`;
    const group = groups.get(key);
    if (group) group.push(s);
    else groups.set(key, [s]);
  }
  return [...groups]
    .map(([key, list]): PeriodTitle => {
      const [first] = list;
      const amounts = new Map<Unit, number>();
      for (const s of list) if (s.amount && s.amountUnit) amounts.set(s.amountUnit, (amounts.get(s.amountUnit) ?? 0) + s.amount);
      const [unit, amount] = [...amounts].sort((a, b) => b[1] - a[1])[0] ?? [];
      return {
        key,
        title: (first.mediaItemId ? first.title : null) ?? first.label!.trim(),
        mediaItemId: first.mediaItemId,
        slug: first.slug,
        coverUrl: first.coverUrl,
        bannerUrl: first.bannerUrl ?? null,
        seconds: list.reduce((n, s) => n + s.durationSeconds, 0),
        detail: unit && amount ? `${amount >= 10_000 ? formatCompact(amount) : formatNumber(amount)} ${unitLabel(unit, amount)}` : pluralize(list.length, "session"),
        amount: unit && amount ? amount : null,
        unit: unit && amount ? unit : null,
        sessions: list.length,
        finished: first.mediaItemId != null && finished.has(first.mediaItemId),
      };
    })
    .sort(byTime);
}

export function buildPeriodTitles(sessions: PeriodSession[], finished: Set<string> = new Set()): PeriodSection[] {
  const byType = new Map<MediaType, PeriodSession[]>();
  for (const s of sessions) {
    const list = byType.get(s.mediaType);
    if (list) list.push(s);
    else byType.set(s.mediaType, [s]);
  }
  return [...byType]
    .map(([type, all]): PeriodSection => {
      const named: PeriodSession[] = all.filter((s) => (s.mediaItemId && s.title) || text(s.label));
      type Group = { names: Map<string, number>; url: string | null; sessions: PeriodSession[] };
      const channels = new Map<string, Group>();
      const loose: PeriodSession[] = [];
      for (const s of named) {
        const channel = type === "youtube" ? channelOf(s) : null;
        if (!channel) {
          loose.push(s);
          continue;
        }
        const key = channelKey(channel.name);
        const c: Group = channels.get(key) ?? { names: new Map(), url: null, sessions: [] };
        c.names.set(channel.name, (c.names.get(channel.name) ?? 0) + s.durationSeconds);
        c.url ??= channel.url;
        c.sessions.push(s);
        channels.set(key, c);
      }
      return {
        type,
        label: PLURAL[type] ?? MEDIA_TYPE_META[type].label,
        seconds: all.reduce((n, s) => n + s.durationSeconds, 0),
        titles: titlesOf(loose, finished),
        channels: [...channels]
          .map(([key, c]): PeriodChannel => {
            const videos = titlesOf(c.sessions, finished);
            return {
              key,
              name: [...c.names].sort((a, b) => b[1] - a[1])[0][0],
              url: c.url,
              coverUrl: videos.find((v) => v.coverUrl)?.coverUrl ?? null,
              seconds: videos.reduce((n, v) => n + v.seconds, 0),
              videos,
            };
          })
          .sort(byTime),
        untitledSeconds: all.reduce((n, s) => n + s.durationSeconds, 0) - named.reduce((n, s) => n + s.durationSeconds, 0),
      };
    })
    .sort(byTime);
}
