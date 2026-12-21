/**
 * Calendar arithmetic on "YYYY-MM-DD" day keys. A key already names a day in its owner's
 * timezone, so it is moved as a plain UTC date, where every day is 24 hours long. No
 * dependencies, so client components can use it without pulling in date-fns.
 */

/** The key as midnight UTC, for Intl formatters set to `timeZone: "UTC"`. */
export function keyDate(key: string): Date {
  return new Date(`${key}T00:00:00Z`);
}

function toKey(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/** The day `days` after (or, when negative, before) a key. */
export function shiftDayKey(key: string, days: number): string {
  const d = keyDate(key);
  d.setUTCDate(d.getUTCDate() + days);
  return toKey(d);
}

/** The same day `months` later; the 31st lands on a shorter month's last day. */
export function shiftMonthKey(key: string, months: number): string {
  const [y, m, d] = key.split("-").map(Number);
  const out = new Date(Date.UTC(y, m - 1 + months, 1));
  const lastDay = new Date(Date.UTC(out.getUTCFullYear(), out.getUTCMonth() + 1, 0)).getUTCDate();
  out.setUTCDate(Math.min(d, lastDay));
  return toKey(out);
}

/** Monday of the week a key falls in. */
export function weekStartKey(key: string): string {
  return shiftDayKey(key, -((keyDate(key).getUTCDay() + 6) % 7));
}
