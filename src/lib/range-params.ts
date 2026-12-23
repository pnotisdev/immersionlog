import { TZDate } from "@date-fns/tz";
import { addDays, addMonths, addYears } from "date-fns";
import { dayEnd, dayKey, dayStart, presetRange, safeTimeZone, type DateRange, type RangePreset } from "./dates";
import { keyDate } from "./day-key";

const PRESETS: RangePreset[] = ["today", "week", "month", "year", "7d", "30d", "1m", "3m", "6m", "365d", "all"];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export interface ResolvedRange extends DateRange {
  preset: RangePreset | "custom";
  fromKey?: string;
  toKey?: string;
  /** Periods back from the current one (0 = current, -1 = previous…). */
  offset: number;
  /** Whether ‹ › can step this range (every preset but "all" and custom ranges). */
  steppable: boolean;
}

/** How far back ‹ can go: ten years of weeks is more than anyone will click through. */
const MAX_BACK = 520;

/** `at` moved back by whole periods on the member's own calendar, not the server's. */
function shiftNow(preset: RangePreset, at: Date, offset: number, tz: string): Date {
  const now = new TZDate(at, safeTimeZone(tz));
  switch (preset) {
    case "today":
      return addDays(now, offset);
    case "week":
    case "7d":
      return addDays(now, offset * 7);
    case "30d":
      return addDays(now, offset * 30);
    case "365d":
      return addDays(now, offset * 365);
    case "month":
    case "1m":
      return addMonths(now, offset);
    case "3m":
      return addMonths(now, offset * 3);
    case "6m":
      return addMonths(now, offset * 6);
    case "year":
      return addYears(now, offset);
    default:
      return now;
  }
}

/** "Nov 3 – 9", "Oct 27 – Nov 2", "Dec 29, 2025 – Jan 4, 2026" for an inclusive pair of day keys. */
export function formatKeyRange(fromKey: string, toKey: string, nowKey: string, locale: "en" | "ja" = "en"): string {
  const sameYear = fromKey.slice(0, 4) === toKey.slice(0, 4);
  const showYear = !sameYear || fromKey.slice(0, 4) !== nowKey.slice(0, 4);
  const md = new Intl.DateTimeFormat(locale, { timeZone: "UTC", month: "short", day: "numeric" });
  const mdy = new Intl.DateTimeFormat(locale, { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" });
  if (fromKey === toKey) return (showYear ? mdy : md).format(keyDate(fromKey));
  if (locale === "ja") {
    const to = fromKey.slice(0, 7) === toKey.slice(0, 7) ? `${Number(toKey.slice(8))}日` : (sameYear ? md : mdy).format(keyDate(toKey));
    return `${(showYear ? mdy : md).format(keyDate(fromKey))}～${to}`;
  }
  const left = (sameYear ? md : mdy).format(keyDate(fromKey));
  const right =
    fromKey.slice(0, 7) === toKey.slice(0, 7) && sameYear
      ? `${Number(toKey.slice(8))}${showYear ? `, ${toKey.slice(0, 4)}` : ""}`
      : (showYear ? mdy : md).format(keyDate(toKey));
  return `${left} – ${right}`;
}

function shiftedLabel(preset: RangePreset, offset: number, range: DateRange, tz: string, now: Date, locale: "en" | "ja"): string {
  const fromKey = dayKey(range.from, tz);
  const lastKey = dayKey(new Date(range.to.getTime() - 1), tz);
  const nowKey = dayKey(now, tz);
  if (preset === "today" && offset === -1) return "Yesterday";
  if (preset === "week" && offset === -1) return "Last week";
  if (preset === "month") {
    return new Intl.DateTimeFormat(locale, { timeZone: "UTC", month: "long", year: "numeric" }).format(keyDate(fromKey));
  }
  if (preset === "year") return locale === "ja" ? `${fromKey.slice(0, 4)}年` : fromKey.slice(0, 4);
  return formatKeyRange(fromKey, lastKey, nowKey, locale);
}

const FIRST_DAY = "2000-01-01";

/**
 * The days from ?from= to ?to=, both included, or null when they aren't a range. Charts have
 * a place for every day of it, and anyone can type years into a public report's address, so
 * it's cut to where a log can be: from 2000, as imports take, to the end of next year.
 */
export function customRange(from: string | undefined, to: string | undefined, tz: string, now = new Date()) {
  if (!from || !to || !DATE_RE.test(from) || !DATE_RE.test(to)) return null;
  const lastDay = `${now.getUTCFullYear() + 1}-12-31`;
  const fromKey = from < FIRST_DAY ? FIRST_DAY : from;
  const toKey = to > lastDay ? lastDay : to;
  const range = { from: dayStart(fromKey, tz), to: dayEnd(toKey, tz), fromKey, toKey };
  return range.to > range.from ? range : null;
}

/** Resolve ?range=…&from=…&to=…&offset=… search params into concrete instants. Defaults to `fallback`. */
export function resolveRange(
  params: { range?: string; from?: string; to?: string; offset?: string },
  tz: string,
  fallback: RangePreset = "week",
  now = new Date(),
  /** Dates in the label follow it; the fixed ones ("This week") are translated where they show. */
  locale: "en" | "ja" = "en",
): ResolvedRange {
  const custom = params.range === "custom" ? customRange(params.from, params.to, tz, now) : null;
  if (custom) {
    return { preset: "custom", ...custom, label: formatKeyRange(custom.fromKey, custom.toKey, dayKey(now, tz), locale), offset: 0, steppable: false };
  }
  const preset = PRESETS.includes(params.range as RangePreset) ? (params.range as RangePreset) : fallback;
  const steppable = preset !== "all";
  const raw = Number.parseInt(params.offset ?? "0", 10);
  const offset = steppable && Number.isFinite(raw) ? Math.max(-MAX_BACK, Math.min(0, raw)) : 0;
  const range = presetRange(preset, tz, shiftNow(preset, now, offset, tz));
  return {
    preset,
    ...range,
    label: offset === 0 ? range.label : shiftedLabel(preset, offset, range, tz, now, locale),
    offset,
    steppable,
  };
}

/**
 * The period to compare a range against: the one before it, cut to the same length
 * when the current one is still in progress (Monday–Wednesday against last
 * Monday–Wednesday, not against all of last week). Null for "all time".
 */
export function previousRange(
  range: ResolvedRange,
  params: { range?: string; from?: string; to?: string },
  tz: string,
  now = new Date(),
): { from: Date; to: Date; noun: string } | null {
  if (range.preset === "all") return null;
  let from: Date;
  let to: Date;
  if (range.steppable) {
    const prev = resolveRange({ ...params, offset: String(range.offset - 1) }, tz, "week", now);
    if (prev.offset === range.offset) return null; // already as far back as it goes
    from = prev.from;
    to = prev.to;
  } else {
    const span = range.to.getTime() - range.from.getTime();
    from = new Date(range.from.getTime() - span);
    to = range.from;
  }
  const elapsed = Math.min(now.getTime(), range.to.getTime()) - range.from.getTime();
  if (elapsed <= 0) return null;
  to = new Date(Math.min(to.getTime(), from.getTime() + elapsed));
  const calendar = range.preset === "week" || range.preset === "month" || range.preset === "year";
  const units: Record<string, string> = { today: "day", week: "week", month: "month", year: "year" };
  const unit = units[range.preset] as string | undefined;
  let noun: string;
  if (calendar && now < range.to) noun = `this point last ${unit}`;
  else if (range.preset === "today" && range.offset === 0) noun = "this time yesterday";
  else if (unit) noun = range.offset === 0 ? `last ${unit}` : `the ${unit} before`;
  else if (range.preset === "custom") noun = "the period before";
  else if (range.preset === "1m") noun = "the month before";
  else if (range.preset === "3m" || range.preset === "6m") noun = `the ${range.preset[0]} months before`;
  else noun = `the ${range.preset === "365d" ? "year" : range.preset.replace("d", " days")} before`;
  return { from, to, noun };
}
