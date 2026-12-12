import {
  ENTRY_STATUSES,
  GOAL_METRICS,
  MEDIA_SOURCES,
  MEDIA_TYPES,
  UNITS,
  type EntryStatus,
  type GoalMetric,
  type MediaSource,
  type MediaType,
  type Unit,
} from "@/db/schema";

const MAX_SESSIONS = 25_000;
const MAX_LIBRARY = 5_000;
const MAX_GOALS = 500;
const MAX_SRS = 5_000;
const MIN_DURATION = 30;
const MAX_DURATION = 24 * 3600;
const EARLIEST_MS = Date.parse("2000-01-01T00:00:00Z");
const FUTURE_SLACK_MS = 5 * 60_000;

export interface BackupSession {
  mediaTitle: string | null;
  mediaSource: MediaSource | null;
  mediaSourceId: string | null;
  mediaType: MediaType;
  label: string | null;
  startedAt: Date;
  durationSeconds: number;
  amount: number | null;
  amountUnit: Unit | null;
  notes: string | null;
}

export interface BackupLibraryEntry {
  mediaTitle: string;
  mediaSource: MediaSource;
  mediaSourceId: string | null;
  mediaType: MediaType;
  status: EntryStatus;
  progress: number;
  progressUnit: Unit | null;
  totalAmount: number | null;
  totalUnit: Unit | null;
  rating: number | null;
  notes: string | null;
  startedAt: string | null;
  finishedAt: string | null;
}

export interface BackupGoal {
  title: string;
  metric: GoalMetric;
  mediaType: MediaType | null;
  target: number;
  startDate: string;
  endDate: string;
}

export interface BackupGrammarProgress {
  pointId: string;
  stage: number;
  nextReviewAt: Date | null;
  lastReviewedAt: Date | null;
  timesCorrect: number;
  timesWrong: number;
  streak: number;
  unlockedAt: Date;
  burned: boolean;
}

export interface BackupKanjiProgress {
  kanji: string;
  stage: number;
  nextReviewAt: Date | null;
  lastReviewedAt: Date | null;
  timesCorrect: number;
  timesWrong: number;
  streak: number;
  unlockedAt: Date;
  burned: boolean;
}

export interface ParsedJsonBackup {
  sessions: BackupSession[];
  library: BackupLibraryEntry[];
  goals: BackupGoal[];
  grammarProgress: BackupGrammarProgress[];
  kanjiProgress: BackupKanjiProgress[];
  skipped: number;
}

function asRecord(v: unknown): Record<string, unknown> | null {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

function cleanStr(v: unknown, maxLen: number): string | null {
  if (typeof v !== "string") return null;
  const trimmed = v.trim();
  return trimmed ? trimmed.slice(0, maxLen) : null;
}

function normalizeMediaType(v: unknown): MediaType | null {
  if (typeof v !== "string") return null;
  const norm = v.trim();
  if (norm === "other") return "other_reading";
  return (MEDIA_TYPES as readonly string[]).includes(norm) ? (norm as MediaType) : null;
}

function normalizeMediaSource(v: unknown): MediaSource | null {
  if (typeof v !== "string") return null;
  const norm = v.trim();
  return (MEDIA_SOURCES as readonly string[]).includes(norm) ? (norm as MediaSource) : null;
}

function normalizeUnit(v: unknown): Unit | null {
  if (typeof v !== "string") return null;
  const norm = v.trim();
  return (UNITS as readonly string[]).includes(norm) ? (norm as Unit) : null;
}

function parseIsoDate(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const trimmed = v.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return null;
  const ms = Date.parse(`${trimmed}T00:00:00Z`);
  return Number.isFinite(ms) ? trimmed : null;
}

function parseTimestamp(v: unknown): Date | null {
  if (typeof v !== "string" && !(v instanceof Date)) return null;
  const d = v instanceof Date ? v : new Date(v);
  const ms = d.getTime();
  return Number.isFinite(ms) ? d : null;
}

function nonNegInt(v: unknown, fallback = 0): number {
  if (typeof v !== "number" || !Number.isFinite(v)) return fallback;
  return Math.max(0, Math.floor(v));
}

function parseSrsFields(obj: Record<string, unknown>) {
  const stageRaw = typeof obj.stage === "number" && Number.isFinite(obj.stage) ? Math.floor(obj.stage) : 1;
  const stage = Math.min(11, Math.max(1, stageRaw));
  const burned = Boolean(obj.burned) || stage >= 11;
  const nextReviewAt = burned ? null : parseTimestamp(obj.nextReviewAt);
  const lastReviewedAt = parseTimestamp(obj.lastReviewedAt);
  const unlockedAt = parseTimestamp(obj.unlockedAt) ?? new Date();
  return {
    stage,
    burned,
    nextReviewAt,
    lastReviewedAt,
    timesCorrect: nonNegInt(obj.timesCorrect),
    timesWrong: nonNegInt(obj.timesWrong),
    streak: nonNegInt(obj.streak),
    unlockedAt,
  };
}

/**
 * Validates and normalizes an immersionlog JSON backup (`immersionlog-export*.json`).
 * Returns `null` if the text is not valid JSON or lacks any recognized backup sections.
 */
export function parseJsonBackup(rawText: string, nowMs = Date.now()): ParsedJsonBackup | null {
  let raw: unknown;
  try {
    raw = JSON.parse(rawText);
  } catch {
    return null;
  }

  const root = asRecord(raw);
  if (!root) return null;

  const hasKnownKey =
    Array.isArray(root.immersionSessions) ||
    Array.isArray(root.libraryEntries) ||
    Array.isArray(root.goals) ||
    asRecord(root.grammar) !== null ||
    asRecord(root.kanji) !== null;
  if (!hasKnownKey) return null;

  const sessions: BackupSession[] = [];
  const library: BackupLibraryEntry[] = [];
  const goals: BackupGoal[] = [];
  const grammarProgress: BackupGrammarProgress[] = [];
  const kanjiProgress: BackupKanjiProgress[] = [];
  let skipped = 0;

  if (Array.isArray(root.libraryEntries)) {
    for (const item of root.libraryEntries) {
      if (library.length >= MAX_LIBRARY) break;
      const obj = asRecord(item);
      if (!obj) {
        skipped++;
        continue;
      }
      const mediaTitle = cleanStr(obj.mediaTitle, 300);
      const mediaType = normalizeMediaType(obj.mediaType);
      const statusRaw = typeof obj.status === "string" ? obj.status.trim() : "";
      const status = (ENTRY_STATUSES as readonly string[]).includes(statusRaw) ? (statusRaw as EntryStatus) : null;
      if (!mediaTitle || !mediaType || !status) {
        skipped++;
        continue;
      }
      const mediaSource = normalizeMediaSource(obj.mediaSource) ?? "manual";
      const mediaSourceId = mediaSource === "manual" ? null : cleanStr(obj.mediaSourceId, 200);
      const progress = nonNegInt(obj.progress);
      const progressUnit = normalizeUnit(obj.progressUnit);
      const totalRaw = typeof obj.totalAmount === "number" && Number.isFinite(obj.totalAmount) ? Math.floor(obj.totalAmount) : null;
      const totalAmount = totalRaw != null && totalRaw > 0 ? totalRaw : null;
      const totalUnit = totalAmount != null ? normalizeUnit(obj.totalUnit) : null;
      const ratingRaw = typeof obj.rating === "number" && Number.isFinite(obj.rating) ? Math.floor(obj.rating) : null;
      const rating = ratingRaw != null && ratingRaw >= 1 && ratingRaw <= 10 ? ratingRaw : null;

      library.push({
        mediaTitle,
        mediaSource: mediaSourceId ? mediaSource : "manual",
        mediaSourceId,
        mediaType,
        status,
        progress: totalAmount != null && progress > totalAmount ? totalAmount : progress,
        progressUnit,
        totalAmount,
        totalUnit,
        rating,
        notes: cleanStr(obj.notes, 5000),
        startedAt: parseIsoDate(obj.startedAt),
        finishedAt: parseIsoDate(obj.finishedAt),
      });
    }
  }

  if (Array.isArray(root.immersionSessions)) {
    for (const item of root.immersionSessions) {
      if (sessions.length >= MAX_SESSIONS) break;
      const obj = asRecord(item);
      if (!obj) {
        skipped++;
        continue;
      }
      const startedAt = parseTimestamp(obj.startedAt);
      const mediaType = normalizeMediaType(obj.mediaType);
      const dur = typeof obj.durationSeconds === "number" && Number.isFinite(obj.durationSeconds) ? Math.round(obj.durationSeconds) : null;
      if (
        !startedAt ||
        !mediaType ||
        dur == null ||
        startedAt.getTime() < EARLIEST_MS ||
        dur < MIN_DURATION ||
        dur > MAX_DURATION ||
        startedAt.getTime() + dur * 1000 > nowMs + FUTURE_SLACK_MS
      ) {
        skipped++;
        continue;
      }
      const mediaTitle = cleanStr(obj.mediaTitle, 300);
      const mediaSource = normalizeMediaSource(obj.mediaSource);
      const mediaSourceId = mediaSource && mediaSource !== "manual" ? cleanStr(obj.mediaSourceId, 200) : null;
      const label = cleanStr(obj.label, 200);
      const amountRaw = typeof obj.amount === "number" && Number.isFinite(obj.amount) ? Math.floor(obj.amount) : null;
      const amountUnit = normalizeUnit(obj.amountUnit);
      const amount = amountRaw != null && amountRaw > 0 && amountUnit ? amountRaw : null;

      sessions.push({
        mediaTitle,
        mediaSource: mediaSourceId ? mediaSource : null,
        mediaSourceId,
        mediaType,
        label,
        startedAt,
        durationSeconds: dur,
        amount,
        amountUnit: amount != null ? amountUnit : null,
        notes: cleanStr(obj.notes, 5000),
      });
    }
  }

  if (Array.isArray(root.goals)) {
    for (const item of root.goals) {
      if (goals.length >= MAX_GOALS) break;
      const obj = asRecord(item);
      if (!obj) {
        skipped++;
        continue;
      }
      const title = cleanStr(obj.title, 200);
      const metricRaw = typeof obj.metric === "string" ? obj.metric.trim() : "";
      const metric = (GOAL_METRICS as readonly string[]).includes(metricRaw) ? (metricRaw as GoalMetric) : null;
      const target = typeof obj.target === "number" && Number.isFinite(obj.target) ? Math.floor(obj.target) : 0;
      const startDate = parseIsoDate(obj.startDate);
      const endDate = parseIsoDate(obj.endDate);
      if (!title || !metric || target <= 0 || !startDate || !endDate || endDate < startDate) {
        skipped++;
        continue;
      }
      const mediaType = obj.mediaType == null ? null : normalizeMediaType(obj.mediaType);
      if (obj.mediaType != null && !mediaType) {
        skipped++;
        continue;
      }
      goals.push({ title, metric, mediaType, target, startDate, endDate });
    }
  }

  const grammarObj = asRecord(root.grammar);
  if (grammarObj && Array.isArray(grammarObj.progress)) {
    for (const item of grammarObj.progress) {
      if (grammarProgress.length >= MAX_SRS) break;
      const obj = asRecord(item);
      const pointId = obj ? cleanStr(obj.pointId, 100) : null;
      if (!obj || !pointId) {
        skipped++;
        continue;
      }
      grammarProgress.push({ pointId, ...parseSrsFields(obj) });
    }
  }

  const kanjiObj = asRecord(root.kanji);
  if (kanjiObj && Array.isArray(kanjiObj.progress)) {
    for (const item of kanjiObj.progress) {
      if (kanjiProgress.length >= MAX_SRS) break;
      const obj = asRecord(item);
      const kanji = obj ? cleanStr(obj.kanji, 8) : null;
      if (!obj || !kanji) {
        skipped++;
        continue;
      }
      kanjiProgress.push({ kanji, ...parseSrsFields(obj) });
    }
  }

  return { sessions, library, goals, grammarProgress, kanjiProgress, skipped };
}
