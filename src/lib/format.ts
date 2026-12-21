/**
 * The one duration format used everywhere (redesign.md §6): under an hour is just
 * minutes, under ten hours shows both units, ten and up drops minutes, and zero is
 * an em dash rather than "0m". Anything under a minute counts as one (a session can be
 * 30 seconds). Never decimal hours.
 * 5400 -> "1h 30m"; 90 -> "1m"; 40 -> "1m"; 37800 -> "10h"; 0 -> "—". In Japanese: "1時間30分".
 */
export function formatDuration(seconds: number, locale: "en" | "ja" = "en"): string {
  const total = Math.max(0, Math.round(seconds));
  if (total === 0) return "—";
  const h = Math.floor(total / 3600);
  const m = total < 60 ? 1 : Math.floor((total % 3600) / 60);
  if (locale === "ja") {
    if (h === 0) return `${m}分`;
    return h >= 10 || m === 0 ? `${formatNumber(h)}時間` : `${h}時間${m}分`;
  }
  if (h === 0) return `${m}m`;
  if (h >= 10 || m === 0) return `${formatNumber(h)}h`;
  return `${h}h ${m}m`;
}

/** 1 -> "1 session"; 3 -> "3 sessions". Avoids the classic "1 sessions" bug. */
export function pluralize(n: number, singular: string, plural = `${singular}s`): string {
  return `${formatNumber(n)} ${n === 1 ? singular : plural}`;
}

/** 5400 -> "01:30:00" for the live timer. */
export function formatClock(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return [h, m, s].map((n) => String(n).padStart(2, "0")).join(":");
}

/** Hours with one decimal: 5400 -> "1.5". */
export function toHours(seconds: number, digits = 1): string {
  return (seconds / 3600).toFixed(digits);
}

const compact = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });
const compactJa = new Intl.NumberFormat("ja", { notation: "compact", maximumFractionDigits: 1 });
const full = new Intl.NumberFormat("en");

/** 1234567 -> "1.2M", or "123.5万" in Japanese. */
export function formatCompact(n: number, locale: "en" | "ja" = "en") {
  return (locale === "ja" ? compactJa : compact).format(n);
}

export function formatNumber(n: number) {
  return full.format(n);
}

const DATES_JA = {
  short: new Intl.DateTimeFormat("ja", { day: "numeric", month: "short" }),
  withYear: new Intl.DateTimeFormat("ja", { day: "numeric", month: "short", year: "numeric" }),
};
const shortDate = new Intl.DateTimeFormat("en", { day: "numeric", month: "short" });
const shortDateWithYear = new Intl.DateTimeFormat("en", { day: "numeric", month: "short", year: "numeric" });

/**
 * The one date format used everywhere (redesign.md §6): relative under a week,
 * then a calendar date — "21 Sep" this year, "21 Sep 2025" otherwise. Never
 * "3w ago" / "2mo ago"; nobody reads elapsed time in weeks or months at a glance.
 * "just now", "42m ago", "10h ago", "3d ago", "21 Sep", "21 Sep 2025".
 */
export function relativeTime(date: Date | string, now = new Date(), locale: "en" | "ja" = "en"): string {
  const d = new Date(date);
  const minutes = Math.floor((now.getTime() - d.getTime()) / 60_000);
  const h = Math.floor(minutes / 60);
  const days = Math.floor(h / 24);
  if (locale === "ja") {
    if (minutes < 1) return "たった今";
    if (minutes < 60) return `${minutes}分前`;
    if (h < 24) return `${h}時間前`;
    if (days < 7) return `${days}日前`;
    return (d.getFullYear() === now.getFullYear() ? DATES_JA.short : DATES_JA.withYear).format(d);
  }
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  if (h < 24) return `${h}h ago`;
  if (days < 7) return `${days}d ago`;
  return d.getFullYear() === now.getFullYear() ? shortDate.format(d) : shortDateWithYear.format(d);
}

/** "2026-09-20" -> "Sep 2026". Used for "tracking since" style copy — never a raw ISO date in UI. */
export function formatMonthYear(dateKey: string, locale: "en" | "ja" = "en"): string {
  const [y, m] = dateKey.slice(0, 7).split("-").map(Number);
  return new Intl.DateTimeFormat(locale, { timeZone: "UTC", month: "short", year: "numeric" }).format(new Date(Date.UTC(y, m - 1, 1)));
}

/** "2026-09-20" -> "Sep 20, 2026". Milestone dates — a day, not just a month, matters there. */
export function formatDate(dateKey: string, locale: "en" | "ja" = "en"): string {
  const [y, m, d] = dateKey.slice(0, 10).split("-").map(Number);
  return new Intl.DateTimeFormat(locale, { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" }).format(new Date(Date.UTC(y, m - 1, d)));
}

/**
 * The future counterpart of relativeTime, for when something is next due: "now",
 * "in 25m", "in 3h", "in 2d". Hours round down until a whole day has passed, so
 * "in 23h" never reads as "in 1d".
 */
export function formatDueIn(date: Date | string, now = new Date(), locale: "en" | "ja" = "en"): string {
  const minutes = Math.ceil((new Date(date).getTime() - now.getTime()) / 60_000);
  const h = Math.floor(minutes / 60);
  if (locale === "ja") {
    if (minutes <= 0) return "今すぐ";
    if (minutes < 60) return `${minutes}分後`;
    return h < 24 ? `${h}時間後` : `${Math.floor(h / 24)}日後`;
  }
  if (minutes <= 0) return "now";
  if (minutes < 60) return `in ${minutes}m`;
  if (h < 24) return `in ${h}h`;
  return `in ${Math.floor(h / 24)}d`;
}
