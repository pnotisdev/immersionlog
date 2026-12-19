import { TZDate } from "@date-fns/tz";
import type { MediaType } from "@/db/schema";
import { dayKey } from "./dates";
import { coveredSeconds, type ListeningSample, type Playback } from "./listening";
import { MEDIA_TYPE_META } from "./media";
import { extractLookupsFromNote } from "./report-insights";
import type { JitenStats, TranscriptAnalysis } from "./sources/types";
import { extractTitleTags } from "./titles-filters";

export interface ListeningSession {
  id: string;
  startedAt: Date;
  mediaType: MediaType;
  mediaItemId: string | null;
  durationSeconds: number;
  notes: string | null;
  mediaItem: { title: string; metadata: Record<string, unknown> | null; source: string; sourceId: string | null } | null;
}
type SampleRow = { sessionId: string; data: ListeningSample };
type Average = { sum: number; seconds: number };
function average(): Average {
  return { sum: 0, seconds: 0 };
}
function add(avg: Average, value: unknown, seconds: number) {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return;
  avg.sum += value * seconds;
  avg.seconds += seconds;
}
export function mean(avg: Average) {
  return avg.seconds ? avg.sum / avg.seconds : null;
}

export function listeningReport(sessions: ListeningSession[], samples: SampleRow[], tz: string) {
  const bySession = new Map<string, ListeningSample[]>();
  for (const { sessionId, data } of samples) {
    const parts = bySession.get(sessionId) ?? [];
    parts.push(data);
    bySession.set(sessionId, parts);
  }
  const pace = average(),
    difficulty = average();
  const trend = new Map<string, { pace: Average; difficulty: Average }>();
  const channels = new Map<string, number>(),
    genres = new Map<string, number>();
  const hours = Array<number>(24).fill(0);
  const videos = new Map<string, { title: string; runtime: number | null; runs: Playback["runs"] }>();
  const words = new Map<string, number>();
  const grammar = new Set<string>();
  let total = 0,
    lookups = 0,
    lookupSeconds = 0,
    dialogue = 0,
    captioned = 0,
    measured = 0,
    subtitles = 0,
    noSubtitles = 0,
    mediaTime = 0,
    manual = 0;
  for (const s of sessions) {
    if (MEDIA_TYPE_META[s.mediaType].group !== "listening") continue;
    const seconds = s.durationSeconds;
    total += seconds;
    hours[new TZDate(s.startedAt, tz).getHours()] += seconds;
    const md = s.mediaItem?.metadata ?? {};
    const j = md.jiten as JitenStats | undefined;
    const tx = md.transcriptAnalysis as TranscriptAnalysis | undefined;
    const speed = (!j?.channelBaseline ? j?.speechSpeed : null) ?? tx?.speechSpeed;
    const level = (!j?.channelBaseline ? j?.difficulty : null) ?? tx?.estimatedDifficulty;
    const day = dayKey(s.startedAt, tz);
    const point = trend.get(day) ?? { pace: average(), difficulty: average() };
    add(pace, speed, seconds);
    add(point.pace, speed, seconds);
    add(difficulty, level, seconds);
    add(point.difficulty, level, seconds);
    trend.set(day, point);
    if (typeof md.channel === "string") channels.set(md.channel, (channels.get(md.channel) ?? 0) + seconds);
    for (const tag of extractTitleTags(md)) genres.set(tag, (genres.get(tag) ?? 0) + seconds);
    const video =
      s.mediaItem?.source === "youtube" && /^[\w-]{11}$/.test(s.mediaItem.sourceId ?? "") && s.mediaItemId
        ? (videos.get(s.mediaItemId) ?? {
            title: s.mediaItem.title,
            runtime: typeof md.lengthSeconds === "number" ? md.lengthSeconds : null,
            runs: [] as Playback["runs"],
          })
        : null;
    const parts = bySession.get(s.id) ?? [];
    if (!parts.some((p) => p.lookups != null)) {
      const n = extractLookupsFromNote(s.notes);
      if (n) {
        lookups += n;
        lookupSeconds += seconds;
      }
    }
    for (const p of parts) {
      if (p.lookups != null) {
        lookups += p.lookups;
        lookupSeconds += p.seconds;
      }
      if (video && !["live", "upcoming"].includes(String(md.broadcast))) {
        video.runtime ??= p.runtime;
        video.runs.push(...p.runs);
      }
      for (const [a, b, rate, cc] of p.runs) {
        const elapsed = (b - a) / rate;
        measured += elapsed;
        mediaTime += b - a;
        if (cc === true) subtitles += elapsed;
        if (cc === false) noSubtitles += elapsed;
        if (p.dialogue != null) captioned += elapsed;
      }
      dialogue += p.dialogue ?? 0;
      if (!p.runs.length && Object.keys(p.words).length) manual++;
      for (const [word, n] of Object.entries(p.words)) words.set(word, (words.get(word) ?? 0) + n);
      for (const id of p.grammar) grammar.add(id);
    }
    if (video && s.mediaItemId) videos.set(s.mediaItemId, video);
  }
  const progress = [...videos].flatMap(([id, v]) => {
    if (!v.runtime || !v.runs.length) return [];
    const unique = coveredSeconds(v.runs, v.runtime);
    const replay = v.runs.reduce((n, [a, b]) => n + b - a, 0) - coveredSeconds(v.runs);
    return [{ id, title: v.title, coverage: unique / v.runtime, replay, runtime: v.runtime, unplayed: v.runtime - unique }];
  });
  const ranked = (m: Map<string, number>) => [...m].sort((a, b) => b[1] - a[1]);
  return {
    total,
    pace,
    difficulty,
    trend: [...trend].sort(([a], [b]) => a.localeCompare(b)),
    hours,
    channels: ranked(channels),
    genres: ranked(genres),
    videos: videos.size,
    progress,
    lookups,
    lookupSeconds,
    dialogue,
    captioned,
    measured,
    mediaTime,
    subtitles,
    noSubtitles,
    words: ranked(words),
    grammar: grammar.size,
    manual,
  };
}
