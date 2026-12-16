import { TZDate } from "@date-fns/tz";
import type { MediaType, Unit } from "@/db/schema";
import { CATEGORY_ORDER, categoryOf, type Category } from "./categories";
import { dayKey, eachDayKey } from "./dates";
import { MEDIA_TYPE_META } from "./media";

/**
 * Everything the Reports page draws, computed in one pass over the sessions in range.
 * Pure and serialisable: the page runs it on the server and hands the result to the
 * client charts as-is.
 */

export interface ReportSession {
  startedAt: Date;
  durationSeconds: number;
  mediaType: MediaType;
  mediaItemId: string | null;
  slug?: string | null;
  title: string | null;
  label: string | null;
  coverUrl: string | null;
  amount: number | null;
  amountUnit: Unit | null;
}

export type Bucketing = "day" | "week" | "month";

export interface ReportBucket {
  key: string;
  /** Axis label. */
  label: string;
  /** Second axis line (day of month under a weekday), when there's room for one. */
  sublabel?: string;
  /** Tooltip heading. */
  title: string;
  total: number;
  byCategory: Partial<Record<Category, number>>;
  current: boolean;
  future: boolean;
}

export interface TitleTotal {
  key: string;
  title: string;
  mediaItemId: string | null;
  slug?: string | null;
  mediaType: MediaType;
  coverUrl: string | null;
  seconds: number;
  sessions: number;
}

export interface Report {
  total: number;
  sessions: number;
  activeDays: number;
  /** Calendar days in the range up to today — the denominator for "per day". */
  elapsedDays: number;
  bucketing: Bucketing;
  buckets: ReportBucket[];
  categories: { category: Category; seconds: number; sessions: number }[];
  types: { mediaType: MediaType; seconds: number; sessions: number }[];
  titles: TitleTotal[];
  groups: { reading: number; listening: number; other: number };
  /** Seconds per local hour of day, 0–23, with each session spread over the hours it covered. */
  hours: number[];
  /** Average seconds per weekday, Monday first, over the weekdays in range up to today. */
  weekdays: number[];
  longest: { seconds: number; title: string; startedAt: string } | null;
  bestDay: { key: string; seconds: number } | null;
  /** Totals per logged unit, with the seconds of the sessions that logged them (for "40m per episode"). */
  amounts: { unit: Unit; amount: number; seconds: number }[];
  /** Characters per hour, from sessions that logged characters. */
  charsPerHour: number | null;
}

export function chooseBucketing(days: number): Bucketing {
  if (days <= 62) return "day";
  if (days <= 400) return "week";
  return "month";
}

const utc = (key: string) => new Date(`${key}T00:00:00Z`);
const axisFormats = (locale: "en" | "ja") => {
  const fmt = (opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(locale, { timeZone: "UTC", ...opts });
  return {
    WEEKDAY: fmt({ weekday: "short" }),
    DAY_TITLE: fmt({ weekday: "short", month: "short", day: "numeric" }),
    MONTH_DAY: locale === "ja" ? fmt({ month: "numeric", day: "numeric" }) : fmt({ month: "short", day: "numeric" }),
    MONTH: fmt({ month: "short" }),
    MONTH_YEAR: fmt({ month: "long", year: "numeric" }),
  };
};

/** Monday of the week containing a day key. */
function weekStart(key: string): string {
  const d = utc(key);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

export function displayTitle(s: { title: string | null; label: string | null; mediaType: MediaType }): string {
  return s.title ?? s.label ?? MEDIA_TYPE_META[s.mediaType].label;
}

export function buildReport({
  sessions,
  chartFrom,
  chartTo,
  tz,
  now = new Date(),
  locale = "en",
}: {
  sessions: ReportSession[];
  /** Span the time chart covers (the range, clamped to real data for "all time"). */
  chartFrom: Date;
  chartTo: Date;
  tz: string;
  now?: Date;
  /** Language of the chart's dates. */
  locale?: "en" | "ja";
}): Report {
  const { WEEKDAY, DAY_TITLE, MONTH_DAY, MONTH, MONTH_YEAR } = axisFormats(locale);
  const todayKey = dayKey(now, tz);
  const dayKeys = eachDayKey(chartFrom, chartTo, tz);
  const bucketing = chooseBucketing(dayKeys.length);

  // --- buckets -------------------------------------------------------------
  const bucketOf = (key: string) => (bucketing === "day" ? key : bucketing === "week" ? weekStart(key) : key.slice(0, 7));
  const spansYears = dayKeys.length > 0 && dayKeys[0].slice(0, 4) !== dayKeys[dayKeys.length - 1].slice(0, 4);
  const buckets: ReportBucket[] = [];
  const bucketIndex = new Map<string, number>();
  for (const k of dayKeys) {
    const b = bucketOf(k);
    if (bucketIndex.has(b)) {
      if (k === todayKey) buckets[bucketIndex.get(b)!].current = true;
      continue;
    }
    bucketIndex.set(b, buckets.length);
    let label: string;
    let sublabel: string | undefined;
    let title: string;
    if (bucketing === "day") {
      if (dayKeys.length <= 14) {
        label = WEEKDAY.format(utc(k));
        sublabel = String(Number(k.slice(8)));
      } else label = String(Number(k.slice(8)));
      title = DAY_TITLE.format(utc(k));
    } else if (bucketing === "week") {
      label = MONTH_DAY.format(utc(b));
      title = locale === "ja" ? `${MONTH_DAY.format(utc(b))}の週` : `Week of ${MONTH_DAY.format(utc(b))}`;
    } else {
      label = spansYears && b.slice(5) === "01" ? b.slice(0, 4) : MONTH.format(utc(`${b}-01`));
      title = MONTH_YEAR.format(utc(`${b}-01`));
    }
    buckets.push({ key: b, label, sublabel, title, total: 0, byCategory: {}, current: k === todayKey, future: k > todayKey });
  }

  // --- one pass over the sessions -----------------------------------------
  const categories = new Map<Category, { seconds: number; sessions: number }>();
  const types = new Map<MediaType, { seconds: number; sessions: number }>();
  const titles = new Map<string, TitleTotal>();
  const days = new Map<string, number>();
  const groups = { reading: 0, listening: 0, other: 0 };
  const hours = new Array<number>(24).fill(0);
  const amounts = new Map<Unit, { amount: number; seconds: number }>();
  let total = 0;
  let longest: Report["longest"] = null;
  let charSeconds = 0;
  let chars = 0;

  for (const s of sessions) {
    const sec = s.durationSeconds;
    total += sec;
    const cat = categoryOf(s.mediaType);
    const key = dayKey(s.startedAt, tz);
    days.set(key, (days.get(key) ?? 0) + sec);

    const bi = bucketIndex.get(bucketOf(key));
    if (bi !== undefined) {
      const b = buckets[bi];
      b.total += sec;
      b.byCategory[cat] = (b.byCategory[cat] ?? 0) + sec;
    }

    const c = categories.get(cat) ?? { seconds: 0, sessions: 0 };
    c.seconds += sec;
    c.sessions++;
    categories.set(cat, c);

    const t = types.get(s.mediaType) ?? { seconds: 0, sessions: 0 };
    t.seconds += sec;
    t.sessions++;
    types.set(s.mediaType, t);

    const titleKey = s.mediaItemId ?? (s.label ? `label:${s.mediaType}:${s.label.toLowerCase()}` : `type:${s.mediaType}`);
    const tt = titles.get(titleKey) ?? {
      key: titleKey,
      title: displayTitle(s),
      mediaItemId: s.mediaItemId,
      slug: s.slug ?? null,
      mediaType: s.mediaType,
      coverUrl: s.coverUrl,
      seconds: 0,
      sessions: 0,
    };
    tt.seconds += sec;
    tt.sessions++;
    titles.set(titleKey, tt);

    groups[MEDIA_TYPE_META[s.mediaType].group] += sec;

    if (!longest || sec > longest.seconds) {
      longest = { seconds: sec, title: displayTitle(s), startedAt: s.startedAt.toISOString() };
    }

    if (s.amount && s.amountUnit) {
      const a = amounts.get(s.amountUnit) ?? { amount: 0, seconds: 0 };
      amounts.set(s.amountUnit, { amount: a.amount + s.amount, seconds: a.seconds + sec });
      if (s.amountUnit === "characters") {
        chars += s.amount;
        charSeconds += sec;
      }
    }

    // Spread the session over the local hours it covered.
    const local = new TZDate(s.startedAt, tz);
    let hour = local.getHours();
    let into = local.getMinutes() * 60 + local.getSeconds();
    let left = sec;
    while (left > 0) {
      const chunk = Math.min(left, 3600 - into);
      hours[hour] += chunk;
      left -= chunk;
      into = 0;
      hour = (hour + 1) % 24;
    }
  }

  // --- weekday averages over the days that have actually happened ----------
  const weekdayTotals = new Array<number>(7).fill(0);
  const weekdayCounts = new Array<number>(7).fill(0);
  for (const k of dayKeys) {
    if (k > todayKey) break;
    const dow = (utc(k).getUTCDay() + 6) % 7;
    weekdayCounts[dow]++;
    weekdayTotals[dow] += days.get(k) ?? 0;
  }
  const weekdays = weekdayTotals.map((t, i) => (weekdayCounts[i] ? t / weekdayCounts[i] : 0));
  const elapsedDays = weekdayCounts.reduce((a, b) => a + b, 0);

  let bestDay: Report["bestDay"] = null;
  for (const [key, seconds] of days) if (!bestDay || seconds > bestDay.seconds) bestDay = { key, seconds };

  return {
    total,
    sessions: sessions.length,
    activeDays: [...days.values()].filter((v) => v > 0).length,
    elapsedDays,
    bucketing,
    buckets,
    categories: CATEGORY_ORDER.filter((c) => categories.has(c))
      .map((category) => ({ category, ...categories.get(category)! }))
      .sort((a, b) => b.seconds - a.seconds),
    types: [...types.entries()].map(([mediaType, v]) => ({ mediaType, ...v })).sort((a, b) => b.seconds - a.seconds),
    titles: [...titles.values()].sort((a, b) => b.seconds - a.seconds),
    groups,
    hours,
    weekdays,
    longest,
    bestDay,
    amounts: [...amounts.entries()].map(([unit, a]) => ({ unit, ...a })).sort((a, b) => b.amount - a.amount),
    charsPerHour: chars > 0 && charSeconds >= 600 ? Math.round(chars / (charSeconds / 3600)) : null,
  };
}

/** Signed percentage change, rounded; null when there's nothing to compare against. */
export function percentDelta(current: number, previous: number): number | null {
  if (previous <= 0) return null;
  return Math.round(((current - previous) / previous) * 100);
}
