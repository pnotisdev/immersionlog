import type { MediaType, Unit } from "@/db/schema";
import { dayKey } from "./dates";
import type { Bucketing, ReportBucket } from "./report";

export interface InsightSession {
  startedAt: Date;
  durationSeconds: number;
  mediaType: MediaType;
  mediaItemId: string | null;
  slug?: string | null;
  title: string | null;
  label: string | null;
  amount: number | null;
  amountUnit: Unit | null;
  notes?: string | null;
  jitenDifficulty?: number | null;
  jitenSpeechSpeed?: number | null;
}

export interface ReadingTrendPoint {
  key: string;
  label: string;
  title: string;
  charsPerHour: number;
  characters: number;
  seconds: number;
}

export interface MediumPace {
  mediaType: MediaType;
  characters: number;
  charsPerHour: number | null;
  pages: number;
  pagesPerHour: number | null;
  seconds: number;
}

export interface ReadingInsights {
  trend: ReadingTrendPoint[];
  deltaPct: number | null;
  byMedium: MediumPace[];
  totalCharacters: number;
  novelEquivalents: number;
  lookups: { count: number; perMinute: number | null };
}

function weekStartKey(key: string): string {
  const d = new Date(`${key}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

function bucketKeyFor(day: string, bucketing: Bucketing): string {
  if (bucketing === "day") return day;
  if (bucketing === "week") return weekStartKey(day);
  return day.slice(0, 7);
}

const LOOKUP_RE = /(\d[\d,]*)\s+lookups?\b|lookups?:\s*(\d[\d,]*)/i;

export function extractLookupsFromNote(notes: string | null | undefined): number {
  if (!notes) return 0;
  const m = LOOKUP_RE.exec(notes);
  if (!m) return 0;
  const raw = (m[1] ?? m[2] ?? "").replace(/,/g, "");
  const n = Number(raw);
  return Number.isSafeInteger(n) && n > 0 ? n : 0;
}

export function buildReadingInsights({
  sessions,
  buckets,
  bucketing,
  tz,
}: {
  sessions: readonly InsightSession[];
  buckets: readonly ReportBucket[];
  bucketing: Bucketing;
  tz: string;
}): ReadingInsights {
  const bucketStats = new Map<string, { chars: number; seconds: number }>();
  const mediumStats = new Map<
    MediaType,
    { chars: number; charSec: number; pages: number; pageSec: number; totalSec: number }
  >();
  let totalCharacters = 0;
  let totalLookups = 0;
  let lookupSeconds = 0;

  for (const s of sessions) {
    const lookups = extractLookupsFromNote(s.notes);
    if (lookups > 0 && s.durationSeconds > 0) {
      totalLookups += lookups;
      lookupSeconds += s.durationSeconds;
    }

    if (!s.amount || s.amount <= 0 || !s.amountUnit) continue;
    if (s.amountUnit !== "characters" && s.amountUnit !== "pages") continue;

    const m = mediumStats.get(s.mediaType) ?? { chars: 0, charSec: 0, pages: 0, pageSec: 0, totalSec: 0 };
    m.totalSec += s.durationSeconds;

    if (s.amountUnit === "characters") {
      totalCharacters += s.amount;
      m.chars += s.amount;
      m.charSec += s.durationSeconds;

      const bKey = bucketKeyFor(dayKey(s.startedAt, tz), bucketing);
      const b = bucketStats.get(bKey) ?? { chars: 0, seconds: 0 };
      b.chars += s.amount;
      b.seconds += s.durationSeconds;
      bucketStats.set(bKey, b);
    } else if (s.amountUnit === "pages") {
      m.pages += s.amount;
      m.pageSec += s.durationSeconds;
    }

    mediumStats.set(s.mediaType, m);
  }

  const trend: ReadingTrendPoint[] = [];
  for (const b of buckets) {
    const stat = bucketStats.get(b.key);
    if (!stat || stat.chars <= 0 || stat.seconds <= 0) continue;
    trend.push({
      key: b.key,
      label: b.sublabel ? `${b.label} ${b.sublabel}` : b.label,
      title: b.title,
      charsPerHour: Math.round(stat.chars / (stat.seconds / 3600)),
      characters: stat.chars,
      seconds: stat.seconds,
    });
  }

  let deltaPct: number | null = null;
  if (trend.length >= 4) {
    const mid = Math.floor(trend.length / 2);
    const first = trend.slice(0, mid);
    const second = trend.slice(mid);
    const firstSec = first.reduce((a, p) => a + p.seconds, 0);
    const firstChars = first.reduce((a, p) => a + p.characters, 0);
    const secondSec = second.reduce((a, p) => a + p.seconds, 0);
    const secondChars = second.reduce((a, p) => a + p.characters, 0);
    if (firstSec > 0 && secondSec > 0 && firstChars > 0) {
      const r1 = firstChars / (firstSec / 3600);
      const r2 = secondChars / (secondSec / 3600);
      deltaPct = Math.round(((r2 - r1) / r1) * 100);
    }
  }

  const byMedium: MediumPace[] = [...mediumStats.entries()]
    .map(([mediaType, m]) => ({
      mediaType,
      characters: m.chars,
      charsPerHour: m.chars > 0 && m.charSec > 0 ? Math.round(m.chars / (m.charSec / 3600)) : null,
      pages: m.pages,
      pagesPerHour: m.pages > 0 && m.pageSec > 0 ? Math.round((m.pages / (m.pageSec / 3600)) * 10) / 10 : null,
      seconds: m.totalSec,
    }))
    .sort((a, b) => b.seconds - a.seconds);

  return {
    trend,
    deltaPct,
    byMedium,
    totalCharacters,
    novelEquivalents: Math.round((totalCharacters / 100_000) * 10) / 10,
    lookups: {
      count: totalLookups,
      perMinute: totalLookups > 0 && lookupSeconds >= 60 ? Math.round((totalLookups / (lookupSeconds / 60)) * 10) / 10 : null,
    },
  };
}

// --- Difficulty comfort zone ------------------------------------------------

export interface DifficultyBand {
  id: string;
  label: string;
  shortLabel: string;
  seconds: number;
  titlesCount: number;
}

export interface DifficultyInsights {
  bands: DifficultyBand[];
  weightedAvgDifficulty: number | null;
  weightedSpeechSpeed: number | null;
  totalTrackedSeconds: number;
  hardestTitle: {
    title: string;
    mediaItemId: string | null;
    slug: string | null;
    difficulty: number;
    seconds: number;
  } | null;
}

const BAND_DEFS = [
  { id: "gentle", label: "Gentle (≤1.5)", shortLabel: "≤1.5", test: (d: number) => d <= 1.5 },
  { id: "approachable", label: "Approachable (1.5–2.2)", shortLabel: "1.5–2.2", test: (d: number) => d > 1.5 && d <= 2.2 },
  { id: "intermediate", label: "Intermediate (2.2–3.0)", shortLabel: "2.2–3.0", test: (d: number) => d > 2.2 && d <= 3.0 },
  { id: "challenging", label: "Challenging (3.0–3.8)", shortLabel: "3.0–3.8", test: (d: number) => d > 3.0 && d <= 3.8 },
  { id: "advanced", label: "Advanced (3.8+)", shortLabel: "3.8+", test: (d: number) => d > 3.8 },
] as const;

const SPOKEN_MEDIA = new Set<MediaType>(["anime", "movie", "series", "youtube", "podcast", "drama_cd", "vrchat"]);

export function buildDifficultyInsights(sessions: readonly InsightSession[]): DifficultyInsights {
  const bandSeconds = new Array<number>(BAND_DEFS.length).fill(0);
  const bandTitles = BAND_DEFS.map(() => new Set<string>());

  let weightedDiffSum = 0;
  let totalTrackedSeconds = 0;
  let weightedSpeechSum = 0;
  let speechSeconds = 0;

  const perTitle = new Map<
    string,
    { title: string; mediaItemId: string | null; slug: string | null; difficulty: number; seconds: number }
  >();

  for (const s of sessions) {
    if (s.jitenDifficulty != null && Number.isFinite(s.jitenDifficulty) && s.durationSeconds > 0) {
      const d = s.jitenDifficulty;
      weightedDiffSum += d * s.durationSeconds;
      totalTrackedSeconds += s.durationSeconds;

      const idx = BAND_DEFS.findIndex((b) => b.test(d));
      if (idx >= 0) {
        bandSeconds[idx] += s.durationSeconds;
        const tKey = s.mediaItemId ?? `${s.mediaType}:${s.title ?? s.label ?? "title"}`;
        bandTitles[idx].add(tKey);

        const prev = perTitle.get(tKey);
        if (prev) {
          prev.seconds += s.durationSeconds;
        } else {
          perTitle.set(tKey, {
            title: s.title ?? s.label ?? "Title",
            mediaItemId: s.mediaItemId,
            slug: s.slug ?? null,
            difficulty: d,
            seconds: s.durationSeconds,
          });
        }
      }
    }

    if (
      SPOKEN_MEDIA.has(s.mediaType) &&
      s.jitenSpeechSpeed != null &&
      Number.isFinite(s.jitenSpeechSpeed) &&
      s.jitenSpeechSpeed > 0 &&
      s.durationSeconds > 0
    ) {
      weightedSpeechSum += s.jitenSpeechSpeed * s.durationSeconds;
      speechSeconds += s.durationSeconds;
    }
  }

  const allTitles = [...perTitle.values()];
  const meaningful = allTitles.filter((t) => t.seconds >= 600);
  const candidates = meaningful.length > 0 ? meaningful : allTitles;
  const hardestTitle =
    candidates.length > 0
      ? candidates.reduce((best, cur) => (cur.difficulty > best.difficulty ? cur : best))
      : null;

  return {
    bands: BAND_DEFS.map((b, i) => ({
      id: b.id,
      label: b.label,
      shortLabel: b.shortLabel,
      seconds: bandSeconds[i],
      titlesCount: bandTitles[i].size,
    })),
    weightedAvgDifficulty: totalTrackedSeconds > 0 ? Math.round((weightedDiffSum / totalTrackedSeconds) * 100) / 100 : null,
    weightedSpeechSpeed: speechSeconds > 0 ? Math.round(weightedSpeechSum / speechSeconds) : null,
    totalTrackedSeconds,
    hardestTitle,
  };
}

// --- Session depth, consistency & milestone pace ----------------------------

export interface DepthBucket {
  id: "quick" | "standard" | "deep" | "marathon";
  label: string;
  rangeLabel: string;
  count: number;
  seconds: number;
}

export interface PaceInsights {
  medianSessionSeconds: number;
  depthBuckets: DepthBucket[];
  consistencyPct: number | null;
  longestStreakInRange: number;
  rollingDailySeconds: number;
  nextMilestone: {
    targetHours: number;
    currentHours: number;
    progressPct: number;
    remainingHours: number;
    daysRemaining: number | null;
    etaDate: string | null;
  } | null;
}

const HOUR_MILESTONES = [25, 50, 100, 250, 500, 750, 1000, 1500, 2000, 3000, 5000, 10000] as const;

export function buildPaceInsights({
  sessions,
  elapsedDays,
  activeDays,
  tz,
  lifetimeSeconds,
  rolling30DaySeconds,
  now = new Date(),
}: {
  sessions: readonly Pick<InsightSession, "startedAt" | "durationSeconds">[];
  elapsedDays: number;
  activeDays: number;
  tz: string;
  lifetimeSeconds: number;
  rolling30DaySeconds: number;
  now?: Date;
}): PaceInsights {
  const durations = sessions.map((s) => s.durationSeconds).filter((d) => d > 0).sort((a, b) => a - b);
  let medianSessionSeconds = 0;
  if (durations.length > 0) {
    const mid = Math.floor(durations.length / 2);
    medianSessionSeconds =
      durations.length % 2 === 1 ? durations[mid] : Math.round((durations[mid - 1] + durations[mid]) / 2);
  }

  const depthBuckets: DepthBucket[] = [
    { id: "quick", label: "Quick", rangeLabel: "< 15m", count: 0, seconds: 0 },
    { id: "standard", label: "Standard", rangeLabel: "15–45m", count: 0, seconds: 0 },
    { id: "deep", label: "Deep", rangeLabel: "45–90m", count: 0, seconds: 0 },
    { id: "marathon", label: "Marathon", rangeLabel: "90m+", count: 0, seconds: 0 },
  ];

  const activeDayKeys = new Set<string>();
  for (const s of sessions) {
    const d = s.durationSeconds;
    if (d <= 0) continue;
    activeDayKeys.add(dayKey(s.startedAt, tz));
    const idx = d < 15 * 60 ? 0 : d < 45 * 60 ? 1 : d < 90 * 60 ? 2 : 3;
    depthBuckets[idx].count += 1;
    depthBuckets[idx].seconds += d;
  }

  const sortedDays = [...activeDayKeys].sort();
  let longestStreakInRange = sortedDays.length > 0 ? 1 : 0;
  let run = sortedDays.length > 0 ? 1 : 0;
  for (let i = 1; i < sortedDays.length; i++) {
    const prevMs = Date.parse(`${sortedDays[i - 1]}T00:00:00Z`);
    const curMs = Date.parse(`${sortedDays[i]}T00:00:00Z`);
    if (Math.round((curMs - prevMs) / 86_400_000) === 1) {
      run += 1;
      if (run > longestStreakInRange) longestStreakInRange = run;
    } else {
      run = 1;
    }
  }

  const consistencyPct = elapsedDays > 0 ? Math.min(100, Math.round((activeDays / elapsedDays) * 100)) : null;
  const rollingDailySeconds = rolling30DaySeconds / 30;
  const lifetimeHours = lifetimeSeconds / 3600;
  const targetHours = HOUR_MILESTONES.find((m) => m > lifetimeHours) ?? null;

  let nextMilestone: PaceInsights["nextMilestone"] = null;
  if (targetHours != null) {
    const targetSec = targetHours * 3600;
    const prevMilestone = [...HOUR_MILESTONES].reverse().find((m) => m <= lifetimeHours) ?? 0;
    const span = targetHours - prevMilestone;
    const progressPct = span > 0 ? Math.max(0, Math.min(99, Math.round(((lifetimeHours - prevMilestone) / span) * 100))) : 0;
    const remainingSec = Math.max(0, targetSec - lifetimeSeconds);
    const daysRemaining = rollingDailySeconds >= 300 ? Math.max(1, Math.ceil(remainingSec / rollingDailySeconds)) : null;
    const etaDate = daysRemaining != null ? new Date(now.getTime() + daysRemaining * 86_400_000).toISOString().slice(0, 10) : null;
    nextMilestone = {
      targetHours,
      currentHours: Math.round(lifetimeHours * 10) / 10,
      progressPct,
      remainingHours: Math.round((remainingSec / 3600) * 10) / 10,
      daysRemaining,
      etaDate,
    };
  }

  return {
    medianSessionSeconds,
    depthBuckets,
    consistencyPct,
    longestStreakInRange,
    rollingDailySeconds,
    nextMilestone,
  };
}

// --- Library completion summary ---------------------------------------------

export interface CompletionSummary {
  finishedTotal: number;
  finishedThisYear: number;
  activeCount: number;
  byType: { mediaType: MediaType; count: number }[];
}

export function buildCompletionSummary(
  entries: readonly { status: string; finishedAt: string | null; mediaType: MediaType }[],
  currentYear: string,
): CompletionSummary {
  let finishedTotal = 0;
  let finishedThisYear = 0;
  let activeCount = 0;
  const counts = new Map<MediaType, number>();

  for (const e of entries) {
    if (e.status === "active") {
      activeCount += 1;
    } else if (e.status === "finished") {
      finishedTotal += 1;
      if (e.finishedAt?.startsWith(currentYear)) finishedThisYear += 1;
      counts.set(e.mediaType, (counts.get(e.mediaType) ?? 0) + 1);
    }
  }

  const byType = [...counts.entries()]
    .map(([mediaType, count]) => ({ mediaType, count }))
    .sort((a, b) => b.count - a.count);

  return { finishedTotal, finishedThisYear, activeCount, byType };
}
