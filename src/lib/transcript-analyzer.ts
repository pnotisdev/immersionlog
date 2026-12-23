/**
 * Japanese transcript & subtitle analyzer. Parses VTT, SRT, YouTube TimedText JSON3 /
 * XML, and plain Japanese text, calculates speech pace (mora/min), kanji density,
 * dictionary JLPT vocabulary distribution, notable words, and verified grammar hits.
 */
import type { TranscriptAnalysis } from "./sources/types";
import { safeFetchText } from "./sources/http";
import {
  classifyJapaneseToken,
  estimateKanjiMora,
  TRANSCRIPT_GRAMMAR_RULES,
} from "./transcript-dictionary";

const NON_SPEECH_CUES = /\[(?:音楽|拍手|笑|歓声|BGM|効果音|music|applause|laughter)\]|（笑）|\(笑\)|[♪♫♬]/gi;
const JP_CHAR_RE = /[\u3040-\u309F\u30A0-\u30FF\u4E00-\u9FFF\u3400-\u4DBF々ー]/g;
const KANJI_CHAR_RE = /[\u4E00-\u9FFF\u3400-\u4DBF]/g;

export type Cue = [start: number, end: number, text: string];

export interface ParsedTranscript {
  cues: Cue[];
  segments: string[];
  joinedText: string;
  speechSeconds: number | null;
}

function cleanCueLine(raw: string): string {
  return raw
    .replace(/<[^<>]+>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(NON_SPEECH_CUES, "")
    .replace(/\s+/g, " ")
    .trim();
}

function parseClockSeconds(ts: string): number | null {
  const m = /^(?:(\d{1,3}):)?(\d{1,2}):(\d{1,2})(?:[.,](\d{1,3}))?$/.exec(ts.trim());
  if (!m) return null;
  const h = Number(m[1] ?? 0);
  const min = Number(m[2]);
  const s = Number(m[3]);
  const ms = Number((m[4] ?? "0").padEnd(3, "0"));
  return h * 3600 + min * 60 + s + ms / 1000;
}

function mergeIntervalsSeconds(intervals: [number, number][]): number | null {
  if (intervals.length === 0) return null;
  const sorted = [...intervals]
    .filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b) && b > a)
    .sort((x, y) => x[0] - y[0]);
  if (sorted.length === 0) return null;
  let total = 0;
  let [curStart, curEnd] = sorted[0];
  for (let i = 1; i < sorted.length; i++) {
    const [s, e] = sorted[i];
    if (s <= curEnd + 0.15) {
      curEnd = Math.max(curEnd, e);
    } else {
      total += curEnd - curStart;
      curStart = s;
      curEnd = e;
    }
  }
  total += curEnd - curStart;
  return total > 0 ? Math.round(total) : null;
}

function dedupeRollingSegments(lines: string[]): string[] {
  const out: string[] = [];
  for (const line of lines) {
    if (!line) continue;
    const prev = out[out.length - 1];
    if (!prev) {
      out.push(line);
      continue;
    }
    if (line === prev || prev.includes(line)) continue;
    if (line.startsWith(prev)) {
      out[out.length - 1] = line;
      continue;
    }
    out.push(line);
  }
  return out;
}

/** Auto-detects VTT, SRT, YouTube json3, YouTube TimedText XML, or plain text. */
export function parseTranscriptInput(raw: string, fallbackDurationSeconds?: number | null): ParsedTranscript {
  const cues: Cue[] = [];
  const trimmed = raw.trim();
  if (!trimmed) return { cues, segments: [], joinedText: "", speechSeconds: null };

  // 1) YouTube JSON3
  if (trimmed.startsWith("{")) {
    try {
      const parsed = JSON.parse(trimmed) as { events?: { tStartMs?: number; dDurationMs?: number; segs?: { utf8?: string }[] }[] };
      if (Array.isArray(parsed.events)) {
        const lines: string[] = [];
        const intervals: [number, number][] = [];
        for (const ev of parsed.events) {
          const text = cleanCueLine((ev.segs ?? []).map((s) => s.utf8 ?? "").join(""));
          if (!text) continue;
          lines.push(text);
          if (typeof ev.tStartMs === "number" && typeof ev.dDurationMs === "number" && ev.dDurationMs > 0) {
            cues.push([ev.tStartMs / 1000, (ev.tStartMs + ev.dDurationMs) / 1000, text]);
            intervals.push([ev.tStartMs / 1000, (ev.tStartMs + ev.dDurationMs) / 1000]);
          }
        }
        const segments = dedupeRollingSegments(lines);
        const speechSeconds = mergeIntervalsSeconds(intervals) ?? (fallbackDurationSeconds && fallbackDurationSeconds > 0 ? Math.round(fallbackDurationSeconds) : null);
        return { cues, segments, joinedText: segments.join("\n"), speechSeconds };
      }
    } catch {
      /* fall through to text parsing */
    }
  }

  // 2) YouTube TimedText XML (<text start="0.5" dur="2.1">...</text>). Cut at the closing
  // tags first: a single pattern for the whole element rescans the rest of the text from
  // every opening tag, which takes minutes on a long transcript that never closes one.
  if (/<text\s+start=/i.test(trimmed)) {
    const lines: string[] = [];
    const intervals: [number, number][] = [];
    for (const part of trimmed.split(/<\/text>/i).slice(0, -1)) {
      const [, attrs = "", body = ""] = /<text\s([^<>]*)>([\s\S]*)/i.exec(part) ?? [];
      const start = Number(/(?:^|\s)start="([0-9.]+)"/i.exec(attrs)?.[1] ?? NaN);
      const dur = Number(/(?:^|\s)dur="([0-9.]+)"/i.exec(attrs)?.[1] ?? 0);
      const text = cleanCueLine(body);
      if (!text || Number.isNaN(start)) continue;
      lines.push(text);
      if (Number.isFinite(dur) && dur > 0) {
        intervals.push([start, start + dur]);
        cues.push([start, start + dur, text]);
      }
    }
    if (lines.length > 0) {
      const segments = dedupeRollingSegments(lines);
      const speechSeconds = mergeIntervalsSeconds(intervals) ?? (fallbackDurationSeconds && fallbackDurationSeconds > 0 ? Math.round(fallbackDurationSeconds) : null);
      return { cues, segments, joinedText: segments.join("\n"), speechSeconds };
    }
  }

  // 3) VTT / SRT
  if (/^WEBVTT/i.test(trimmed) || /\d{1,2}:\d{2}(?::\d{2})?[.,]\d{3}\s+-->\s+\d{1,2}:\d{2}/.test(trimmed)) {
    const rawLines = trimmed.split(/\r?\n/);
    const lines: string[] = [];
    const intervals: [number, number][] = [];
    let currentTime: [number, number] | null = null;
    let buf: string[] = [];

    const flush = () => {
      const text = cleanCueLine(buf.join(" "));
      if (text) {
        lines.push(text);
        if (currentTime) { intervals.push(currentTime); cues.push([...currentTime, text]); }
      }
      buf = [];
      currentTime = null;
    };

    for (const line of rawLines) {
      const s = line.trim();
      if (!s) {
        flush();
        continue;
      }
      if (/^(?:WEBVTT|Kind:|Language:|NOTE\b|STYLE\b)/i.test(s) || /^\d+$/.test(s)) continue;
      const tm = /^([\d:.,]+)\s+-->\s+([\d:.,]+)/.exec(s);
      if (tm) {
        flush();
        const a = parseClockSeconds(tm[1]);
        const b = parseClockSeconds(tm[2]);
        if (a != null && b != null && b > a) currentTime = [a, b];
        continue;
      }
      buf.push(s);
    }
    flush();

    const segments = dedupeRollingSegments(lines);
    const speechSeconds = mergeIntervalsSeconds(intervals) ?? (fallbackDurationSeconds && fallbackDurationSeconds > 0 ? Math.round(fallbackDurationSeconds) : null);
    return { cues, segments, joinedText: segments.join("\n"), speechSeconds };
  }

  // 4) Plain Japanese transcript
  const segments = trimmed
    .split(/(?<=[。！？\n])/)
    .map(cleanCueLine)
    .filter(Boolean);
  const speechSeconds = fallbackDurationSeconds && fallbackDurationSeconds > 0 ? Math.round(fallbackDurationSeconds) : null;
  return { cues, segments, joinedText: segments.join("\n"), speechSeconds };
}

/**
 * Counts approximate Japanese mora:
 * - Kana mora exclude small glide vowels (ゃゅょぁぃぅぇぉ), while っ/ー/ん count as 1 mora each.
 * - Kanji characters estimate mora from their primary KANJIDIC2 reading length (fallback 2).
 */
export function countJapaneseMora(text: string): number {
  let mora = 0;
  for (const ch of text) {
    if (/[\u3041-\u3096\u30A1-\u30FAー]/.test(ch)) {
      if (!/[ゃゅょぁぃぅぇぉゎャュョァィゥェォヮヵヶ]/.test(ch)) mora += 1;
    } else if (/[\u4E00-\u9FFF\u3400-\u4DBF]/.test(ch)) {
      mora += estimateKanjiMora(ch);
    }
  }
  return mora;
}

const wordSegmenter = typeof Intl !== "undefined" && "Segmenter" in Intl ? new Intl.Segmenter("ja", { granularity: "word" }) : null;

export function analyzeJapaneseTranscript(input: {
  raw: string;
  captionSource: TranscriptAnalysis["captionSource"];
  durationSeconds?: number | null;
}): TranscriptAnalysis {
  const parsed = parseTranscriptInput(input.raw);
  const text = parsed.joinedText;
  const jpChars = text.match(JP_CHAR_RE) ?? [];
  const characterCount = jpChars.length;
  if (characterCount === 0) {
    throw new Error("No Japanese text found in the transcript.");
  }

  const uniqueKanjiSet = new Set(text.match(KANJI_CHAR_RE) ?? []);
  const allKanjiCount = (text.match(KANJI_CHAR_RE) ?? []).length;
  const kanjiDensityPct = Math.round((allKanjiCount / characterCount) * 1000) / 10;

  const segments: string[] = [];
  if (wordSegmenter) {
    for (const seg of wordSegmenter.segment(text)) {
      if (seg.isWordLike) segments.push(seg.segment);
    }
  } else {
    segments.push(...(text.match(/[\u3040-\u309F\u30A0-\u30FF\u4E00-\u9FFFー]+/g) ?? []));
  }

  const counts = { n5: 0, n4: 0, n3: 0, n2: 0, n1: 0, beyond: 0 };
  const wordStream: string[] = [];
  const uniqueWordSet = new Set<string>();
  const hardMap = new Map<string, { level: "N2" | "N1" | "N1+"; count: number; meaning?: string }>();

  for (const seg of segments) {
    const classified = classifyJapaneseToken(seg);
    if (!classified) continue;
    wordStream.push(seg);
    uniqueWordSet.add(seg);
    counts[classified.tier] += 1;

    if (classified.tier === "n2" || classified.tier === "n1" || classified.tier === "beyond") {
      const level = classified.tier === "n2" ? "N2" : classified.tier === "n1" ? "N1" : "N1+";
      const prev = hardMap.get(seg);
      if (prev) {
        prev.count += 1;
      } else if (classified.kanjiChars.length > 0 || seg.length >= 4) {
        hardMap.set(seg, { level, count: 1, meaning: classified.gloss });
      }
    }
  }

  const wordCount = Math.max(1, wordStream.length);
  const pct = (n: number) => Math.round((n / wordCount) * 1000) / 10;
  const jlptBreakdown = {
    n5: pct(counts.n5),
    n4: pct(counts.n4),
    n3: pct(counts.n3),
    n2: pct(counts.n2),
    n1: pct(counts.n1),
    beyond: pct(counts.beyond),
  };

  // MATTR (Moving-Average Type-Token Ratio) over 50-word windows so long vs short transcripts compare fairly.
  let mattr = 0.5;
  if (wordStream.length <= 50) {
    mattr = uniqueWordSet.size / wordCount;
  } else {
    const win = 50;
    let sum = 0;
    let windows = 0;
    for (let i = 0; i <= wordStream.length - win; i += 5) {
      sum += new Set(wordStream.slice(i, i + win)).size / win;
      windows += 1;
    }
    mattr = windows > 0 ? sum / windows : 0.5;
  }

  // Speech speed (mora/min), only when we have usable speech duration.
  const effectiveSeconds =
    parsed.speechSeconds && parsed.speechSeconds >= 10
      ? Math.min(parsed.speechSeconds, input.durationSeconds && input.durationSeconds > 0 ? input.durationSeconds : parsed.speechSeconds)
      : null;
  const totalMora = countJapaneseMora(text);
  const rawSpeed = effectiveSeconds ? (totalMora / effectiveSeconds) * 60 : null;
  const speechSpeed = rawSpeed != null && rawSpeed >= 60 && rawSpeed <= 750 ? Math.round(rawSpeed) : null;

  const avgUtteranceChars =
    parsed.segments.length > 0 ? Math.round((characterCount / parsed.segments.length) * 10) / 10 : null;

  // Grammar spotting against verified Immersionlog grammar deck points.
  const grammarHits: TranscriptAnalysis["grammarHits"] = [];
  for (const rule of TRANSCRIPT_GRAMMAR_RULES) {
    const matches = text.match(rule.pattern);
    if (matches && matches.length > 0) {
      grammarHits.push({ id: rule.id, deckId: rule.deckId, title: rule.title, count: matches.length });
    }
  }
  grammarHits.sort((a, b) => b.count - a.count || a.id.localeCompare(b.id));

  // Calibrated 0–5 difficulty score combining kanji density, N2+ lexical load, lexical diversity, speech speed, and grammar tier.
  const advancedShare = (counts.n2 + counts.n1 * 1.4 + counts.beyond * 1.8) / wordCount;
  const easyShare = (counts.n5 + counts.n4 * 0.8) / wordCount;
  const kanjiFactor = Math.min(1, kanjiDensityPct / 34); // ~34% kanji is very dense native prose/lectures
  const speedFactor = speechSpeed != null ? Math.max(0, Math.min(1, (speechSpeed - 160) / 300)) : 0.45;
  const diversityFactor = Math.max(0, Math.min(1, (mattr - 0.45) / 0.38));
  const grammarTierBoost = grammarHits.some((g) => g.deckId === "n1")
    ? 0.35
    : grammarHits.some((g) => g.deckId === "n2")
      ? 0.2
      : 0;

  const rawScore =
    1.1 +
    kanjiFactor * 1.35 +
    Math.min(1.5, advancedShare * 5.2) +
    diversityFactor * 0.65 +
    speedFactor * 0.6 +
    grammarTierBoost -
    easyShare * 0.55;

  const estimatedDifficulty = Math.round(Math.max(0.5, Math.min(5, rawScore)) * 100) / 100;

  const hardestWords = [...hardMap.entries()]
    .sort((a, b) => {
      const tierScore = (lvl: "N2" | "N1" | "N1+") => (lvl === "N1+" ? 3 : lvl === "N1" ? 2 : 1);
      return tierScore(b[1].level) - tierScore(a[1].level) || b[1].count - a[1].count;
    })
    .slice(0, 12)
    .map(([surface, info]) => ({
      surface,
      level: info.level,
      count: info.count,
      ...(info.meaning ? { meaning: info.meaning } : {}),
    }));

  return {
    estimatedDifficulty,
    characterCount,
    wordCount,
    uniqueWords: uniqueWordSet.size,
    uniqueKanji: uniqueKanjiSet.size,
    kanjiDensityPct,
    speechSpeed,
    speechSeconds: effectiveSeconds,
    avgUtteranceChars,
    jlptBreakdown,
    kanjiChars: [...uniqueKanjiSet].slice(0, 600).join(""),
    hardestWords,
    grammarHits: grammarHits.slice(0, 8),
    captionSource: input.captionSource,
    analyzedAt: new Date().toISOString(),
  };
}

interface CaptionTrackEntry {
  baseUrl?: string;
  languageCode?: string;
  kind?: string;
}

function extractBalancedArray(src: string, startBracketIndex: number): string | null {
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = startBracketIndex; i < src.length && i < startBracketIndex + 50_000; i++) {
    const ch = src[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === "[") depth += 1;
    else if (ch === "]") {
      depth -= 1;
      if (depth === 0) return src.slice(startBracketIndex, i + 1);
    }
  }
  return null;
}

/**
 * Best-effort server-side caption fetch for a YouTube video. YouTube blocks some datacenter IPs
 * with consent/bot walls, so failures return `{ ok: false, reason }` cleanly without throwing.
 */
export async function fetchYouTubeCaptionsBestEffort(
  videoId: string,
  durationSeconds?: number | null,
): Promise<{ ok: true; analysis: TranscriptAnalysis; raw: string } | { ok: false; reason: string }> {
  if (!/^[A-Za-z0-9_-]{11}$/.test(videoId)) {
    return { ok: false, reason: "Invalid YouTube video ID." };
  }
  try {
    const watchUrl = new URL(`https://www.youtube.com/watch?v=${videoId}&hl=ja`);
    const watchRes = await safeFetchText(watchUrl, {
      allowedHosts: ["www.youtube.com"],
      maxBytes: 2_500_000,
    });
    const html = watchRes.text;

    if (html.includes('"LOGIN_REQUIRED"') || html.includes("bot ではないことを確認")) {
      return {
        ok: false,
        reason:
          "YouTube requires sign-in on server IPs to serve captions. Paste the transcript below or use Browser Extension v2.1 to auto-analyze from your browser.",
      };
    }

    const marker = '"captionTracks":[';
    const idx = html.indexOf(marker);
    if (idx === -1) {
      return {
        ok: false,
        reason: "Could not read captions directly from the server (YouTube consent wall or no Japanese captions). Use Browser Extension v2.1 or paste captions below.",
      };
    }

    const arrayJson = extractBalancedArray(html, idx + '"captionTracks":'.length);
    if (!arrayJson) {
      return { ok: false, reason: "Could not parse YouTube caption tracks." };
    }

    const tracks = JSON.parse(arrayJson) as CaptionTrackEntry[];
    const jaTracks = tracks.filter((t) => typeof t.languageCode === "string" && t.languageCode.toLowerCase().startsWith("ja") && typeof t.baseUrl === "string");
    if (jaTracks.length === 0) {
      return { ok: false, reason: "No Japanese caption tracks were advertised for this video." };
    }

    // Prefer manual human Japanese subtitles over ASR auto-captions.
    const manual = jaTracks.find((t) => t.kind !== "asr");
    const chosen = manual ?? jaTracks[0];
    const trackUrl = new URL(chosen.baseUrl!, "https://www.youtube.com");
    if (trackUrl.protocol !== "https:" || trackUrl.hostname !== "www.youtube.com") {
      return { ok: false, reason: "Unsupported caption track host." };
    }
    trackUrl.searchParams.set("fmt", "json3");
    const captionRes = await safeFetchText(trackUrl, {
      allowedHosts: ["www.youtube.com"],
      accept: "json",
      maxBytes: 2_000_000,
    });
    const captionSource: TranscriptAnalysis["captionSource"] = chosen.kind === "asr" ? "youtube_auto" : "youtube_manual";
    const analysis = analyzeJapaneseTranscript({ raw: captionRes.text, captionSource, durationSeconds });
    return { ok: true, analysis, raw: captionRes.text };
  } catch (err) {
    return {
      ok: false,
      reason: err instanceof Error ? err.message : "Could not fetch captions from YouTube.",
    };
  }
}
