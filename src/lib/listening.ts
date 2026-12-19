import { z } from "zod";
import { contentWords } from "./japanese-words";
import { parseTranscriptInput, type Cue } from "./transcript-analyzer";
import { TRANSCRIPT_GRAMMAR_RULES } from "./transcript-dictionary";

const position = z.number().min(0).max(86_400);
export const playbackSchema = z.object({
  runtime: position.positive().nullable(),
  // Media start, media end, playback rate, displayed subtitles (unknown = null).
  runs: z
    .array(z.tuple([position, position, z.number().min(0.1).max(16), z.boolean().nullable()]))
    .max(600)
    .refine((rows) => rows.every(([start, end]) => end > start)),
});
export type Playback = z.infer<typeof playbackSchema>;
export type ListeningSample = Playback & {
  dialogue: number | null;
  words: Record<string, number>;
  grammar: string[];
  lookups: number | null;
  seconds: number;
};

export function unionRanges(ranges: [number, number][]) {
  const merged: [number, number][] = [];
  for (const [a, b] of ranges.slice().sort((x, y) => x[0] - y[0])) {
    if (b <= a) continue;
    const last = merged.at(-1);
    if (last && last[1] >= a) last[1] = Math.max(last[1], b);
    else merged.push([a, b]);
  }
  return merged;
}
export function coveredSeconds(runs: Playback["runs"], runtime = Infinity) {
  return unionRanges(runs.map(([a, b]) => [a, Math.min(b, runtime)])).reduce((n, [a, b]) => n + b - a, 0);
}

// A cue is credited once per pass at its midpoint. Adjacent runs (e.g. a
// speed change) can't count the same word twice. Dialogue is actual elapsed
// time within the union of caption intervals, including replays.
export async function measurePlayback(playback: Playback, cues: Cue[]) {
  const intervals = unionRanges(cues.map(([a, b]) => [a, b]));
  const lines: string[] = [];
  let dialogue = 0;
  let characters = 0;
  for (const [start, end, rate] of playback.runs) {
    for (const [a, b] of intervals) {
      if (a >= end) break;
      dialogue += Math.max(0, Math.min(end, b) - Math.max(start, a)) / rate;
    }
    let previous = "";
    for (const [a, b, text] of cues) {
      const mid = (a + b) / 2;
      if (start <= mid && mid < end) {
        characters += text.length;
        if (characters > 500_000) throw new Error("Too much caption text");
        lines.push(previous && text.startsWith(previous) ? text.slice(previous.length) : text);
        previous = text;
      }
    }
  }
  return { dialogue: cues.length && playback.runs.length ? dialogue : null, ...(await exposure(lines.join("\n"))) };
}

export async function exposure(text: string) {
  return {
    words: await contentWords(text).then(
      (r) => r.words,
      (err) => {
        // Playback ranges and grammar still count when the tokenizer is unavailable.
        console.warn("[listening] caption words skipped:", err instanceof Error ? err.message : err);
        return {};
      },
    ),
    grammar: TRANSCRIPT_GRAMMAR_RULES.filter((rule) => text.match(rule.pattern)).map((rule) => rule.id),
  };
}

export async function buildSample(
  playback: Playback,
  seconds: number,
  raw?: string,
  lookups?: number | null,
): Promise<ListeningSample> {
  const time = playback.runs.reduce((n, [a, b, rate]) => n + (b - a) / rate, 0);
  if (time > seconds + 5 || playback.runs.some(([, b]) => playback.runtime && b > playback.runtime + 2)) {
    throw new Error("Playback exceeds the recorded session");
  }
  const cues = raw ? parseTranscriptInput(raw).cues : [];
  return { ...playback, seconds, lookups: lookups ?? null, ...(await measurePlayback(playback, cues)) };
}
