import { MEDIA_TYPES, type EntryStatus, type MediaType, type Unit } from "@/db/schema";
import { MEDIA_TYPE_META } from "@/lib/media";

export const IMPORTED_SESSION_NOTE = "Estimated from imported progress";

export const READING_MEDIA_TYPES = new Set<MediaType>(
  MEDIA_TYPES.filter((t) => MEDIA_TYPE_META[t].group === "reading"),
);

export interface EstimatedImportSession {
  durationSeconds: number;
  amount: number | null;
  amountUnit: Unit | null;
}

const MAX_IMPORTED_SECONDS = 500 * 3600;
const DAY_MS = 86_400_000;
const DEFAULT_CHARS_PER_HOUR = 10_000;

function positiveNum(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null;
}

function jitenCharCount(metadata: Record<string, unknown> | null): number | null {
  const jiten = metadata?.jiten;
  if (!jiten || typeof jiten !== "object") return null;
  return positiveNum((jiten as { characterCount?: unknown }).characterCount);
}

/**
 * Estimates immersion duration for an imported library entry when no logged sessions
 * exist for that title yet. Never emits synthetic `characters` amounts so user
 * reading-speed metrics (chars/hr) remain grounded in real timed sessions.
 */
export function estimateImportedDuration(input: {
  mediaType: MediaType;
  status: EntryStatus;
  progress: number;
  progressUnit: Unit | null;
  totalAmount: number | null;
  totalUnit: Unit | null;
  metadata: Record<string, unknown> | null;
  repeat?: number | null;
}): EstimatedImportSession | null {
  if (input.status === "planning") return null;
  const progress = Math.max(0, Math.floor(input.progress || 0));
  if (progress <= 0 && input.status !== "finished") return null;

  const totalAmount = positiveNum(input.totalAmount);
  const jitenChars = jitenCharCount(input.metadata);
  const format = typeof input.metadata?.format === "string" ? input.metadata.format.toUpperCase() : null;

  let durationSeconds = 0;
  let amount: number | null = null;
  let amountUnit: Unit | null = null;

  switch (input.mediaType) {
    case "anime": {
      const baseEps = progress > 0 ? progress : input.status === "finished" ? (totalAmount ?? (format === "MOVIE" ? 1 : 0)) : 0;
      if (baseEps <= 0) return null;
      const extraEps =
        input.status === "finished" && totalAmount && input.repeat && input.repeat > 0
          ? Math.min(Math.floor(input.repeat), 20) * totalAmount
          : 0;
      const eps = baseEps + extraEps;
      const epMins =
        positiveNum(input.metadata?.episodeMinutes) ??
        (format === "MOVIE" ? 90 : format === "TV_SHORT" ? 5 : format === "MUSIC" ? 4 : 24);
      durationSeconds = Math.round(eps * epMins * 60);
      amount = eps;
      amountUnit = "episodes";
      break;
    }

    case "visual_novel": {
      if (input.status === "finished") {
        const lenMin = positiveNum(input.metadata?.lengthMinutes);
        if (lenMin) {
          durationSeconds = Math.round(lenMin * 60);
        } else if (jitenChars) {
          durationSeconds = Math.round((jitenChars / DEFAULT_CHARS_PER_HOUR) * 3600);
        } else {
          return null;
        }
      } else if (progress > 0 && input.progressUnit === "characters") {
        durationSeconds = Math.round((progress / DEFAULT_CHARS_PER_HOUR) * 3600);
      } else {
        return null;
      }
      amount = null;
      amountUnit = null;
      break;
    }

    case "manga": {
      const unit = input.progressUnit ?? input.totalUnit ?? "chapters";
      const count = progress > 0 ? progress : input.status === "finished" ? (totalAmount ?? 0) : 0;
      const safeCount = count > 0 && unit !== "characters" ? count : null;
      const safeUnit = safeCount != null && unit !== "characters" ? unit : null;
      if (input.status === "finished" && jitenChars) {
        durationSeconds = Math.round((jitenChars / DEFAULT_CHARS_PER_HOUR) * 3600);
        amount = safeCount;
        amountUnit = safeUnit;
      } else if (count > 0) {
        if (unit === "volumes") durationSeconds = Math.round(count * 45 * 60);
        else if (unit === "pages") durationSeconds = Math.round(count * 1.5 * 60);
        else if (unit === "chapters") durationSeconds = Math.round(count * 8 * 60);
        else if (unit === "characters") durationSeconds = Math.round((count / DEFAULT_CHARS_PER_HOUR) * 3600);
        else return null;
        amount = safeCount;
        amountUnit = safeUnit;
      } else {
        return null;
      }
      break;
    }

    case "light_novel":
    case "book":
    case "graded_reader": {
      const unit = input.progressUnit ?? input.totalUnit ?? MEDIA_TYPE_META[input.mediaType].defaultUnit;
      const count = progress > 0 ? progress : input.status === "finished" ? (totalAmount ?? 0) : 0;
      const safeCount = count > 0 && unit !== "characters" ? count : null;
      const safeUnit = safeCount != null && unit !== "characters" ? unit : null;
      if (input.status === "finished" && jitenChars) {
        durationSeconds = Math.round((jitenChars / DEFAULT_CHARS_PER_HOUR) * 3600);
        amount = safeCount;
        amountUnit = safeUnit;
      } else if (count > 0) {
        if (unit === "volumes") durationSeconds = Math.round(count * 4 * 3600);
        else if (unit === "pages") durationSeconds = Math.round(count * 2 * 60);
        else if (unit === "chapters") durationSeconds = Math.round(count * 20 * 60);
        else if (unit === "characters") durationSeconds = Math.round((count / DEFAULT_CHARS_PER_HOUR) * 3600);
        else return null;
        amount = safeCount;
        amountUnit = safeUnit;
      } else {
        return null;
      }
      break;
    }

    case "movie": {
      if (input.status !== "finished") return null;
      durationSeconds = 90 * 60;
      amount = 1;
      amountUnit = "items";
      break;
    }

    case "series": {
      const eps = progress > 0 ? progress : input.status === "finished" ? (totalAmount ?? 0) : 0;
      if (eps <= 0) return null;
      durationSeconds = Math.round(eps * 45 * 60);
      amount = eps;
      amountUnit = "episodes";
      break;
    }

    default:
      return null;
  }

  if (!Number.isFinite(durationSeconds) || durationSeconds < 60) return null;
  return {
    durationSeconds: Math.min(MAX_IMPORTED_SECONDS, Math.round(durationSeconds)),
    amount,
    amountUnit,
  };
}

function formatIsoDate(year: number, month: number, day: number): string | null {
  if (!Number.isInteger(year) || year < 1990 || year > 2100) return null;
  if (!Number.isInteger(month) || month < 1 || month > 12) return null;
  if (!Number.isInteger(day) || day < 1 || day > 31) return null;
  const maxDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const clampedDay = Math.min(day, maxDay);
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(clampedDay).padStart(2, "0")}`;
}

export function parseIsoDateString(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.startsWith("0000")) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(trimmed);
  if (!m) return null;
  return formatIsoDate(Number(m[1]), Number(m[2]), Number(m[3]));
}

export function parseAniListFuzzyDate(
  d: { year?: number | null; month?: number | null; day?: number | null } | null | undefined,
): string | null {
  if (!d?.year || !Number.isInteger(d.year) || d.year < 1990 || d.year > 2100) return null;
  const month = d.month && d.month >= 1 && d.month <= 12 ? d.month : 1;
  const day = d.day && d.day >= 1 && d.day <= 31 ? d.day : 1;
  return formatIsoDate(d.year, month, day);
}

export function parseMalDateString(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.startsWith("0000") || trimmed.startsWith("00-00")) return null;
  const iso = parseIsoDateString(trimmed);
  if (iso) return iso;
  const us = /^(\d{2})-(\d{2})-(\d{2}|\d{4})$/.exec(trimmed);
  if (!us) return null;
  const month = Number(us[1]);
  const day = Number(us[2]);
  const rawYear = Number(us[3]);
  const year = us[3].length === 2 ? (rawYear >= 90 ? 1900 + rawYear : 2000 + rawYear) : rawYear;
  return formatIsoDate(year, month, day);
}

/**
 * Picks a historical timestamp for an estimated imported session: prefers real completion
 * or start dates clamped before today, then updatedAt before today, and otherwise places
 * it 400 days before `fallbackAnchor` so all-time totals update without inflating today's
 * streak, heatmap, or weekly/monthly leaderboards.
 */
export function resolveImportSessionDate(input: {
  finishedAt?: string | null;
  startedAt?: string | null;
  updatedAt?: Date | null;
  fallbackAnchor: Date;
  now?: Date;
}): Date {
  const now = input.now ?? new Date();
  const todayUtcStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const yesterdayNoon = new Date(todayUtcStart.getTime() - 12 * 3600 * 1000);

  const dateStr = parseIsoDateString(input.finishedAt) ?? parseIsoDateString(input.startedAt);
  if (dateStr) {
    const parsed = new Date(`${dateStr}T12:00:00Z`);
    if (!Number.isNaN(parsed.getTime())) {
      return parsed.getTime() >= todayUtcStart.getTime() ? yesterdayNoon : parsed;
    }
  }

  const minUpdated = Date.UTC(1990, 0, 1);
  if (
    input.updatedAt &&
    !Number.isNaN(input.updatedAt.getTime()) &&
    input.updatedAt.getTime() >= minUpdated &&
    input.updatedAt.getTime() < todayUtcStart.getTime()
  ) {
    return input.updatedAt;
  }

  return new Date(input.fallbackAnchor.getTime() - 400 * DAY_MS);
}

/**
 * Dates worth trusting on a library entry. List imports used to stamp the day of the import
 * itself as both start and finish, and adding a title as "in progress" still does, so a date
 * equal to the day the entry was created says when it was added, not when it was watched.
 * The day before counts too when the entry was made just after midnight UTC: a long import
 * stamps the day it began.
 */
export function withoutImportStamp(entry: { startedAt: string | null; finishedAt: string | null; createdAt: Date }): {
  startedAt: string | null;
  finishedAt: string | null;
} {
  const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);
  const stamps = [day(entry.createdAt.getTime()), day(entry.createdAt.getTime() - 15 * 60_000)];
  const real = (d: string | null) => (d && !stamps.includes(d) ? d : null);
  return { startedAt: real(entry.startedAt), finishedAt: real(entry.finishedAt) };
}
