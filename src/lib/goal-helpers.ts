import type { GoalMetric, MediaType } from "@/db/schema";

export type GoalPresetKey = "week" | "month" | "quarter" | "year" | "30d" | "90d";

export const GOAL_PRESET_LABELS: Record<GoalPresetKey, string> = {
  week: "This week",
  month: "This month",
  quarter: "This quarter",
  year: "This year",
  "30d": "Next 30 days",
  "90d": "Next 90 days",
};

export const GOAL_PRESET_KEYS: GoalPresetKey[] = ["week", "month", "quarter", "year", "30d", "90d"];

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

/** Local calendar date as YYYY-MM-DD. */
export function toIsoDate(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Parse YYYY-MM-DD into a UTC midnight Date, or null if malformed. */
function parseIsoUtc(dateStr: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return null;
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return dt;
}

/** Period presets computed in local calendar time for whole-day goal boundaries. */
export function computeGoalPreset(kind: GoalPresetKey, now = new Date()): [string, string] {
  const y = now.getFullYear();
  const m = now.getMonth();
  if (kind === "year") return [`${y}-01-01`, `${y}-12-31`];
  if (kind === "month") {
    const end = new Date(y, m + 1, 0);
    return [toIsoDate(new Date(y, m, 1)), toIsoDate(end)];
  }
  if (kind === "quarter") {
    const qStartMonth = Math.floor(m / 3) * 3;
    const start = new Date(y, qStartMonth, 1);
    const end = new Date(y, qStartMonth + 3, 0);
    return [toIsoDate(start), toIsoDate(end)];
  }
  if (kind === "week") {
    const dow = (now.getDay() + 6) % 7;
    const mon = new Date(y, m, now.getDate() - dow);
    const sun = new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + 6);
    return [toIsoDate(mon), toIsoDate(sun)];
  }
  const span = kind === "90d" ? 89 : 29;
  const start = new Date(y, m, now.getDate());
  const end = new Date(y, m, now.getDate() + span);
  return [toIsoDate(start), toIsoDate(end)];
}

/** Returns which preset matches `(startDate, endDate)` today, if any. */
export function detectGoalPreset(startDate: string, endDate: string, now = new Date()): GoalPresetKey | null {
  for (const key of GOAL_PRESET_KEYS) {
    const [s, e] = computeGoalPreset(key, now);
    if (s === startDate && e === endDate) return key;
  }
  return null;
}

/** Inclusive day count between two YYYY-MM-DD dates; 0 if invalid or end < start. */
export function inclusiveDays(startDate: string, endDate: string): number {
  const s = parseIsoUtc(startDate);
  const e = parseIsoUtc(endDate);
  if (!s || !e || e.getTime() < s.getTime()) return 0;
  return Math.round((e.getTime() - s.getTime()) / 86_400_000) + 1;
}

const MONTH_DAY = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const MONTH_DAY_YEAR = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

/** Concise human-readable range, e.g. "Jan 1 – Dec 31, 2026". */
export function formatGoalDateRange(startDate: string, endDate: string, locale: "en" | "ja" = "en"): string {
  const s = parseIsoUtc(startDate);
  const e = parseIsoUtc(endDate);
  if (!s || !e) return `${startDate} → ${endDate}`;
  if (locale === "ja") {
    const date = (d: Date, year: boolean) => new Intl.DateTimeFormat("ja", { timeZone: "UTC", month: "short", day: "numeric", ...(year ? { year: "numeric" } : {}) }).format(d);
    if (startDate === endDate) return date(s, true);
    return `${date(s, true)}～${date(e, s.getUTCFullYear() !== e.getUTCFullYear())}`;
  }
  if (startDate === endDate) return MONTH_DAY_YEAR.format(s);
  if (s.getUTCFullYear() === e.getUTCFullYear()) {
    return `${MONTH_DAY.format(s)} – ${MONTH_DAY_YEAR.format(e)}`;
  }
  return `${MONTH_DAY_YEAR.format(s)} – ${MONTH_DAY_YEAR.format(e)}`;
}

/**
 * Date range to prefill when duplicating a goal: if the original period already ended
 * before today, shift it to start today with the same duration in days.
 */
export function renewedDateRange(startDate: string, endDate: string, now = new Date()): [string, string] {
  const today = toIsoDate(now);
  if (endDate >= today) return [startDate, endDate];
  const days = Math.max(1, inclusiveDays(startDate, endDate));
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() + days - 1);
  return [today, toIsoDate(end)];
}

export interface GoalTemplate {
  id: string;
  label: string;
  hint: string;
  title: string;
  metric: GoalMetric;
  mediaType: MediaType | null;
  target: number;
  preset: GoalPresetKey;
}

export const GOAL_TEMPLATES: GoalTemplate[] = [
  {
    id: "year-365h",
    label: "365 hours this year",
    hint: "1 hr/day across all media",
    title: "365 hours this year",
    metric: "time",
    mediaType: null,
    target: 365,
    preset: "year",
  },
  {
    id: "month-30h",
    label: "30 hours this month",
    hint: "~1 hr/day steady pace",
    title: "30 hours this month",
    metric: "time",
    mediaType: null,
    target: 30,
    preset: "month",
  },
  {
    id: "month-15h",
    label: "15 hours this month",
    hint: "~30 min/day light pace",
    title: "15 hours this month",
    metric: "time",
    mediaType: null,
    target: 15,
    preset: "month",
  },
  {
    id: "quarter-500k",
    label: "500k characters in 90 days",
    hint: "~5.5k chars/day reading",
    title: "500,000 characters in 90 days",
    metric: "characters",
    mediaType: null,
    target: 500_000,
    preset: "90d",
  },
  {
    id: "month-50ep",
    label: "50 episodes of anime this month",
    hint: "~1–2 episodes/day",
    title: "50 episodes of anime this month",
    metric: "episodes",
    mediaType: "anime",
    target: 50,
    preset: "month",
  },
  {
    id: "quarter-100h",
    label: "100 hours in 90 days",
    hint: "~1 hr 7 min/day sprint",
    title: "100 hours in 90 days",
    metric: "time",
    mediaType: null,
    target: 100,
    preset: "90d",
  },
];
