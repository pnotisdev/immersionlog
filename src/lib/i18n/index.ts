/**
 * Interface languages. The English text in the code is the key: `t("Save session")` shows
 * as is in English and is looked up in src/lib/i18n/ja.ts for Japanese, falling back to
 * the English when a phrase isn't there yet. Server components get `t` from getT()
 * (./server.ts), client components from useT() (./client.tsx).
 *
 * - `{name}` placeholders are filled from the second argument; numbers get separators.
 * - `one|other` picks by `n`: t("{n} day|{n} days", { n }). Japanese needs one form.
 * - `ctx::Text` tells apart English words that need different translations
 *   ("timer::Paused" and "Paused"); the prefix never shows.
 * - `~::` keys are patterns, for finished English that reaches t() from shared code and
 *   server actions with its values already in it: "~::Images must be under {n}MB" also
 *   translates t("Images must be under 2MB"). The values themselves are looked up too.
 */
import type { Unit } from "@/db/schema";
import { keyDate } from "@/lib/day-key";
import { formatCompact, formatDate, formatDueIn, formatDuration, formatMonthYear, formatNumber, relativeTime } from "@/lib/format";
import { GOAL_METRIC_LABELS, unitLabel } from "@/lib/media";
import { localTitles } from "./titles";

export const LOCALES = ["en", "ja"] as const;
export type Locale = (typeof LOCALES)[number];
/** Each language in its own name, so it can be found by someone who can't read the current one. */
export const LOCALE_NAMES: Record<Locale, string> = { en: "English", ja: "日本語" };

export type Messages = Record<string, string>;
export type Vars = Record<string, string | number>;

export function localeOf(user: { language?: string | null } | null | undefined): Locale {
  return user?.language === "ja" ? "ja" : "en";
}

export interface Translate {
  (text: string, vars?: Vars): string;
  locale: Locale;
  /** Query results with works under their Japanese titles, in Japanese (./titles.ts). */
  titles<D>(data: D): D;
  /** A label mid-sentence: "visual novel" in English, as is in Japanese. */
  inline(label: string): string;
  /** "1h 30m" / "1時間30分" */
  duration(seconds: number): string;
  /** "3h ago" / "3時間前" */
  relative(date: Date | string, now?: Date): string;
  /** "in 3h" / "3時間後" */
  dueIn(date: Date | string, now?: Date): string;
  /** A "YYYY-MM-DD" day: "Sep 20, 2026" / "2026年9月20日" */
  date(key: string): string;
  /** "Sep 2026" / "2026年9月" */
  monthYear(key: string): string;
  /** "12 episodes" / "12話" */
  amount(n: number, unit: Unit): string;
  /** How far into a title: "12 / 24 episodes" / "12 / 24話". Null when there is nothing to count. */
  progress(p: { progress?: number | null; progressUnit: Unit | null; totalAmount?: number | null; totalUnit?: Unit | null }): string | null;
  /** What a goal counts, after a number: "hours" / "時間", "episodes" / "話". */
  unit(metric: Unit | "time"): string;
  /** "1.2M" / "120万" */
  compact(n: number): string;
  /** A "YYYY-MM-DD" day: "Wed, Dec 16" / "12月16日(水)". */
  day(key: string, opts?: { weekday?: boolean; year?: boolean }): string;
  /** Short weekday of a "YYYY-MM-DD" day: "Wed" / "水". */
  weekday(key: string): string;
}

/** Japanese counts with a suffix and no space: 12話, 300ページ. */
export const JA_COUNTERS: Record<Unit, string> = {
  episodes: "話",
  chapters: "話",
  volumes: "巻",
  pages: "ページ",
  characters: "文字",
  words: "語",
  items: "件",
};

const CONTEXT = /^[a-z]+::/;
const PATTERN = "~::";

interface Pattern {
  regex: RegExp;
  names: string[];
  to: string;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** A value formatted in English by shared code: "7h 52m" -> "7時間52分", "258.6K" -> "25.9万", "Dec 16, 2026" -> "2026年12月16日". */
function japaneseValue(value: string): string {
  const date = value.match(/^([A-Z][a-z]{2}) (\d{1,2}), (\d{4})$/);
  const month = date ? MONTHS.indexOf(date[1]) + 1 : 0;
  if (date && month) return formatDate(`${date[3]}-${String(month).padStart(2, "0")}-${date[2].padStart(2, "0")}`, "ja");
  const time = value.match(/^(?:([\d,]+)h)? ?(?:(\d+)m)?$/);
  if (time && value) return `${time[1] ? `${time[1]}時間` : ""}${time[2] ? `${time[2]}分` : ""}`;
  const compact = value.match(/^([\d.]+)([KM])$/);
  return compact ? formatCompact(Number(compact[1]) * (compact[2] === "M" ? 1e6 : 1e3), "ja") : value;
}

/** Most literal text first, so a specific pattern wins over a loose one. */
function compilePatterns(messages: Messages): Pattern[] {
  return Object.entries(messages)
    .filter(([key]) => key.startsWith(PATTERN))
    .map(([key, to]) => ({ from: key.slice(PATTERN.length), to }))
    .sort((a, b) => b.from.replace(/\{\w+\}/g, "").length - a.from.replace(/\{\w+\}/g, "").length)
    .map(({ from, to }) => ({
      regex: new RegExp(`^${from.replace(/[.*+?^$()|[\]\\]/g, "\\$&").replace(/\{\w+\}/g, "(.+)")}$`, "s"),
      names: [...from.matchAll(/\{(\w+)\}/g)].map((m) => m[1]),
      to,
    }));
}

export function createTranslator(locale: Locale, messages: Messages = {}): Translate {
  let patterns: Pattern[] | null = null;
  const byPattern = (text: string): string | undefined => {
    patterns ??= compilePatterns(messages);
    for (const p of patterns) {
      const m = text.match(p.regex);
      if (m) return p.to.replace(/\{(\w+)\}/g, (_, name: string) => {
        const value = m[p.names.indexOf(name) + 1];
        return messages[value] ?? japaneseValue(value);
      });
    }
  };
  const t = ((text: string, vars?: Vars) => {
    if (locale !== "en" && !vars && !(text in messages)) return byPattern(text) ?? text.replace(CONTEXT, "");
    let out = (locale === "en" ? undefined : messages[text]) ?? text.replace(CONTEXT, "");
    if (!vars) return out;
    if (typeof vars.n === "number" && out.includes("|")) {
      const [one, other] = out.split("|");
      out = vars.n === 1 ? one : other;
    }
    return out.replace(/\{(\w+)\}/g, (whole, name: string) => {
      const v = vars[name];
      return v === undefined ? whole : typeof v === "number" ? formatNumber(v) : v;
    });
  }) as Translate;
  t.locale = locale;
  t.titles = (data) => localTitles(locale, data);
  t.inline = (label) => (locale === "en" ? label.toLowerCase() : t(label));
  t.duration = (seconds) => formatDuration(seconds, locale);
  t.relative = (date, now) => relativeTime(date, now, locale);
  t.dueIn = (date, now) => formatDueIn(date, now, locale);
  t.date = (key) => formatDate(key, locale);
  t.monthYear = (key) => formatMonthYear(key, locale);
  t.compact = (n) => formatCompact(n, locale);
  t.amount = (n, unit) => (locale === "ja" ? `${formatNumber(n)}${JA_COUNTERS[unit]}` : `${formatNumber(n)} ${unitLabel(unit, n)}`);
  t.progress = ({ progress, progressUnit, totalAmount, totalUnit }) => {
    const done = progress ?? 0;
    const total = totalUnit === progressUnit ? totalAmount : null;
    if (!progressUnit || (done <= 0 && !total)) return null;
    const count = total ? `${t.compact(done)} / ${t.compact(total)}` : t.compact(done);
    return locale === "ja" ? `${count}${JA_COUNTERS[progressUnit]}` : `${count} ${unitLabel(progressUnit, total ?? done)}`;
  };
  t.unit = (metric) => (locale === "ja" ? (metric === "time" ? "時間" : JA_COUNTERS[metric]) : GOAL_METRIC_LABELS[metric]);
  t.day = (key, { weekday = true, year = false } = {}) =>
    new Intl.DateTimeFormat(locale, {
      timeZone: "UTC",
      month: "short",
      day: "numeric",
      ...(weekday ? { weekday: "short" } : {}),
      ...(year ? { year: "numeric" } : {}),
    }).format(keyDate(key));
  t.weekday = (key) => new Intl.DateTimeFormat(locale, { timeZone: "UTC", weekday: "short" }).format(keyDate(key));
  return t;
}
