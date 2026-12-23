import { TZDate } from "@date-fns/tz";
import {
  addDays,
  endOfDay,
  endOfMonth,
  endOfYear,
  startOfDay,
  startOfMonth,
  startOfWeek,
  startOfYear,
  subDays,
  subMonths,
} from "date-fns";
import { keyDate, shiftDayKey } from "./day-key";

const VALID_TZ_CACHE = new Set<string>(["UTC"]);

/** True when `tz` is a valid IANA timezone accepted by both Intl and @date-fns/tz. */
export function isValidTimeZone(tz: string): boolean {
  const trimmed = tz.trim();
  if (!trimmed || trimmed.length > 64) return false;
  if (VALID_TZ_CACHE.has(trimmed)) return true;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: trimmed });
    if (Number.isNaN(new TZDate(0, trimmed).getTime())) return false;
    if (VALID_TZ_CACHE.size < 600) VALID_TZ_CACHE.add(trimmed);
    return true;
  } catch {
    return false;
  }
}

/** Normalize any user-supplied timezone to a valid IANA zone, falling back to UTC. */
export function safeTimeZone(tz: string | null | undefined): string {
  if (typeof tz !== "string") return "UTC";
  const trimmed = tz.trim();
  return isValidTimeZone(trimmed) ? trimmed : "UTC";
}

/** "2026-09-15" for the given instant, in the user's timezone. */
export function dayKey(date: Date, tz: string): string {
  const zone = safeTimeZone(tz);
  const d = new TZDate(date, zone);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/** Midnight (start) of the given "YYYY-MM-DD" in the user's timezone, as a UTC instant. */
export function dayStart(key: string, tz: string): Date {
  const zone = safeTimeZone(tz);
  const [y, m, d] = key.split("-").map(Number);
  return new Date(new TZDate(y, m - 1, d, zone).getTime());
}

/**
 * Exclusive end (next midnight) of a "YYYY-MM-DD" in tz. Built from the next calendar
 * day rather than start + 24h, which is an hour off when the clocks change that day.
 */
export function dayEnd(key: string, tz: string): Date {
  const zone = safeTimeZone(tz);
  const [y, m, d] = key.split("-").map(Number);
  return new Date(new TZDate(y, m - 1, d + 1, zone).getTime());
}

export type RangePreset = "today" | "week" | "month" | "year" | "7d" | "30d" | "1m" | "3m" | "6m" | "365d" | "all";

export interface DateRange {
  /** inclusive */
  from: Date;
  /** exclusive */
  to: Date;
  label: string;
}

/** Resolve a preset to concrete UTC instants using the user's timezone. */
export function presetRange(preset: RangePreset, tz: string, now = new Date()): DateRange {
  const zone = safeTimeZone(tz);
  const n = new TZDate(now, zone);
  const toDate = (d: Date) => new Date(d.getTime());
  switch (preset) {
    case "today":
      return { from: toDate(startOfDay(n)), to: toDate(addDays(startOfDay(n), 1)), label: "Today" };
    case "week": {
      const s = startOfWeek(n, { weekStartsOn: 1 });
      return { from: toDate(s), to: toDate(addDays(s, 7)), label: "This week" };
    }
    case "month":
      return { from: toDate(startOfMonth(n)), to: toDate(addDays(startOfDay(endOfMonth(n)), 1)), label: "This month" };
    case "year":
      return { from: toDate(startOfYear(n)), to: toDate(addDays(startOfDay(endOfYear(n)), 1)), label: "This year" };
    case "7d":
      return { from: toDate(startOfDay(subDays(n, 6))), to: toDate(addDays(startOfDay(n), 1)), label: "Last 7 days" };
    case "30d":
      return { from: toDate(startOfDay(subDays(n, 29))), to: toDate(addDays(startOfDay(n), 1)), label: "Last 30 days" };
    // Rolling months: from the same date one, three or six months back, through today.
    case "1m":
      return { from: toDate(addDays(startOfDay(subMonths(n, 1)), 1)), to: toDate(addDays(startOfDay(n), 1)), label: "Past month" };
    case "3m":
      return { from: toDate(addDays(startOfDay(subMonths(n, 3)), 1)), to: toDate(addDays(startOfDay(n), 1)), label: "Past 3 months" };
    case "6m":
      return { from: toDate(addDays(startOfDay(subMonths(n, 6)), 1)), to: toDate(addDays(startOfDay(n), 1)), label: "Past 6 months" };
    case "365d":
      return { from: toDate(startOfDay(subDays(n, 364))), to: toDate(addDays(startOfDay(n), 1)), label: "Last 365 days" };
    case "all":
      return { from: new Date(0), to: toDate(endOfDay(n)), label: "All time" };
  }
}

/** Jan 1–Dec 31 of an arbitrary year (not just "this year" like the "year" preset), in tz. */
export function yearRange(year: number, tz: string): DateRange {
  const zone = safeTimeZone(tz);
  const from = new Date(new TZDate(year, 0, 1, zone).getTime());
  const to = new Date(new TZDate(year + 1, 0, 1, zone).getTime());
  return { from, to, label: `${year}` };
}

/**
 * The same local time `months` earlier, on the member's calendar. Subtracting from a plain
 * Date uses the server's (UTC) one, where the 1st in Tokyo is still the last of the month.
 */
export function monthsBefore(date: Date, months: number, tz: string): Date {
  return new Date(subMonths(new TZDate(date, safeTimeZone(tz)), months).getTime());
}

/**
 * Every "YYYY-MM-DD" from `from` up to (excluding) `to`, in tz. Only the ends need the time
 * zone: the days between are counted on the calendar, which stays quick over many years.
 */
export function eachDayKey(from: Date, to: Date, tz: string): string[] {
  if (!(from < to)) return [];
  const first = dayKey(from, tz);
  const last = dayKey(new Date(to.getTime() - 1), tz);
  const days = (keyDate(last).getTime() - keyDate(first).getTime()) / 86_400_000;
  return Array.from({ length: days + 1 }, (_, i) => shiftDayKey(first, i));
}

/** For <input type="datetime-local">: local wall-clock string in tz, no seconds. */
export function toLocalInputValue(date: Date, tz: string): string {
  const zone = safeTimeZone(tz);
  const d = new TZDate(date, zone);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Inverse of toLocalInputValue: interpret "YYYY-MM-DDTHH:mm" as wall-clock in tz. */
export function fromLocalInputValue(value: string, tz: string): Date {
  const zone = safeTimeZone(tz);
  const [datePart, timePart = "00:00"] = value.split("T");
  const [y, m, d] = datePart.split("-").map(Number);
  const [hh, mm] = timePart.split(":").map(Number);
  return new Date(new TZDate(y, m - 1, d, hh, mm, zone).getTime());
}
