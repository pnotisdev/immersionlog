import type { MediaType, Unit } from "@/db/schema";
import { dayEnd, dayKey, dayStart } from "./dates";
import { formatCompact, formatDuration } from "./format";
import { MEDIA_TYPE_META } from "./media";
import { longestStreak } from "./progression";

export interface SeasonInfo {
  key: string;
  label: string;
  fromKey: string;
  toKey: string;
  from: Date;
  to: Date;
  daysLeft: number;
}

export interface BingoSessionInput {
  mediaType: MediaType;
  startedAt: Date;
  durationSeconds: number;
  amount: number | null;
  amountUnit: Unit | null;
}

export interface BingoFinishedInput {
  title: string;
  titleNative?: string | null;
  type: MediaType;
}

export interface BingoCell {
  id: string;
  title: string;
  subtitle: string;
  completed: boolean;
  progressText: string;
  percent: number;
  detail: string | null;
  /** `detail` under its Japanese title, when it names a work. */
  detailNative?: string | null;
}

export interface SeasonalBingoData {
  season: SeasonInfo;
  cells: BingoCell[];
  completedCount: number;
  bingoLines: number;
  winningCellIds: string[];
}

export const BINGO_WIN_LINES = [
  [0, 1, 2],
  [3, 4, 5],
  [6, 7, 8],
  [0, 3, 6],
  [1, 4, 7],
  [2, 5, 8],
  [0, 4, 8],
  [2, 4, 6],
] as const;

function daysInFeb(year: number): number {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0 ? 29 : 28;
}

/**
 * Resolves the anime-style 3-month immersion season containing `now` in `tz`:
 * - Winter YYYY = Dec (YYYY-1) – Feb YYYY
 * - Spring YYYY = Mar – May YYYY
 * - Summer YYYY = Jun – Aug YYYY
 * - Fall YYYY   = Sep – Nov YYYY
 */
export function currentSeason(now = new Date(), tz = "UTC"): SeasonInfo {
  const todayKey = dayKey(now, tz);
  const [y, m] = todayKey.split("-").map(Number);

  let seasonName: "winter" | "spring" | "summer" | "fall";
  let seasonYear = y;
  let fromKey: string;
  let toKey: string;

  if (m === 12) {
    seasonName = "winter";
    seasonYear = y + 1;
    fromKey = `${y}-12-01`;
    toKey = `${seasonYear}-02-${String(daysInFeb(seasonYear)).padStart(2, "0")}`;
  } else if (m <= 2) {
    seasonName = "winter";
    seasonYear = y;
    fromKey = `${y - 1}-12-01`;
    toKey = `${y}-02-${String(daysInFeb(y)).padStart(2, "0")}`;
  } else if (m <= 5) {
    seasonName = "spring";
    fromKey = `${y}-03-01`;
    toKey = `${y}-05-31`;
  } else if (m <= 8) {
    seasonName = "summer";
    fromKey = `${y}-06-01`;
    toKey = `${y}-08-31`;
  } else {
    seasonName = "fall";
    fromKey = `${y}-09-01`;
    toKey = `${y}-11-30`;
  }

  const label = `${seasonName.charAt(0).toUpperCase()}${seasonName.slice(1)} ${seasonYear}`;
  const todayMs = Date.parse(`${todayKey}T00:00:00Z`);
  const endMs = Date.parse(`${toKey}T00:00:00Z`);
  const daysLeft = Math.max(0, Math.round((endMs - todayMs) / 86_400_000) + 1);

  return {
    key: `${seasonName}-${seasonYear}`,
    label,
    fromKey,
    toKey,
    from: dayStart(fromKey, tz),
    to: dayEnd(toKey, tz),
    daysLeft,
  };
}

function pickFinished(entries: BingoFinishedInput[], types: readonly MediaType[]): BingoFinishedInput | null {
  return entries.find((e) => types.includes(e.type)) ?? null;
}

export function evaluateSeasonalBingo(
  season: SeasonInfo,
  tz: string,
  sessions: BingoSessionInput[],
  finishedEntries: BingoFinishedInput[],
): SeasonalBingoData {
  let listeningSec = 0;
  let readingSec = 0;
  let chars = 0;
  const activeDays = new Set<string>();

  for (const s of sessions) {
    const group = MEDIA_TYPE_META[s.mediaType]?.group ?? "reading";
    if (group === "listening") listeningSec += s.durationSeconds;
    else readingSec += s.durationSeconds;
    if (s.amount && s.amountUnit === "characters") chars += s.amount;
    if (s.durationSeconds > 0) activeDays.add(dayKey(s.startedAt, tz));
  }

  const bestStreak = longestStreak(activeDays);

  const animeHit = pickFinished(finishedEntries, ["anime", "movie", "series"]);
  const mangaHit = pickFinished(finishedEntries, ["manga"]);
  const vnGameHit = pickFinished(finishedEntries, ["visual_novel", "game"]);
  const bookLnHit = pickFinished(finishedEntries, ["book", "light_novel", "graded_reader"]);

  const cells: BingoCell[] = [
    {
      id: "finish_anime",
      title: "Finish 1 Anime",
      subtitle: "Anime, film or series",
      completed: animeHit !== null,
      progressText: animeHit ? "1 / 1 done" : "0 / 1",
      percent: animeHit ? 100 : 0,
      detail: animeHit?.title ?? null,
      detailNative: animeHit?.titleNative ?? null,
    },
    {
      id: "listen_10h",
      title: "10h Listening",
      subtitle: "Anime, podcasts & audio",
      completed: listeningSec >= 36_000,
      progressText: `${formatDuration(listeningSec)} / 10h`,
      percent: Math.min(100, Math.round((listeningSec / 36_000) * 100)),
      detail: listeningSec >= 36_000 ? `${formatDuration(listeningSec)} total` : null,
    },
    {
      id: "finish_manga",
      title: "Finish 1 Manga",
      subtitle: "Complete a manga entry",
      completed: mangaHit !== null,
      progressText: mangaHit ? "1 / 1 done" : "0 / 1",
      percent: mangaHit ? 100 : 0,
      detail: mangaHit?.title ?? null,
      detailNative: mangaHit?.titleNative ?? null,
    },
    {
      id: "chars_100k",
      title: "100k Chars Read",
      subtitle: "Logged character volume",
      completed: chars >= 100_000,
      progressText: `${formatCompact(chars)} / 100k`,
      percent: Math.min(100, Math.round((chars / 100_000) * 100)),
      detail: chars >= 100_000 ? `${formatCompact(chars)} chars` : null,
    },
    {
      id: "streak_7d",
      title: "7-Day Streak",
      subtitle: "Consecutive active days",
      completed: bestStreak >= 7,
      progressText: `${Math.min(7, bestStreak)} / 7 days`,
      percent: Math.min(100, Math.round((bestStreak / 7) * 100)),
      detail: bestStreak >= 7 ? `${bestStreak}d best this season` : null,
    },
    {
      id: "read_10h",
      title: "10h Reading",
      subtitle: "VNs, manga, books & web",
      completed: readingSec >= 36_000,
      progressText: `${formatDuration(readingSec)} / 10h`,
      percent: Math.min(100, Math.round((readingSec / 36_000) * 100)),
      detail: readingSec >= 36_000 ? `${formatDuration(readingSec)} total` : null,
    },
    {
      id: "finish_vn_game",
      title: "Finish 1 VN / Game",
      subtitle: "Visual novel or game",
      completed: vnGameHit !== null,
      progressText: vnGameHit ? "1 / 1 done" : "0 / 1",
      percent: vnGameHit ? 100 : 0,
      detail: vnGameHit?.title ?? null,
      detailNative: vnGameHit?.titleNative ?? null,
    },
    {
      id: "days_20",
      title: "20 Active Days",
      subtitle: "Show up across the season",
      completed: activeDays.size >= 20,
      progressText: `${activeDays.size} / 20 days`,
      percent: Math.min(100, Math.round((activeDays.size / 20) * 100)),
      detail: activeDays.size >= 20 ? `${activeDays.size} days active` : null,
    },
    {
      id: "finish_book_ln",
      title: "Finish 1 Book / LN",
      subtitle: "Novel, LN or graded reader",
      completed: bookLnHit !== null,
      progressText: bookLnHit ? "1 / 1 done" : "0 / 1",
      percent: bookLnHit ? 100 : 0,
      detail: bookLnHit?.title ?? null,
      detailNative: bookLnHit?.titleNative ?? null,
    },
  ];

  let bingoLines = 0;
  const winningIds = new Set<string>();
  for (const line of BINGO_WIN_LINES) {
    if (line.every((idx) => cells[idx].completed)) {
      bingoLines++;
      for (const idx of line) winningIds.add(cells[idx].id);
    }
  }

  return {
    season,
    cells,
    completedCount: cells.filter((c) => c.completed).length,
    bingoLines,
    winningCellIds: [...winningIds],
  };
}
