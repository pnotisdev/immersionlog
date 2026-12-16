/**
 * Read a duration the way people type one into a single box: "45", "45m", "1h",
 * "1h30", "1h 30m", "1:30", "1.5h", "90 min", "1時間30分". A bare number is minutes (nobody logs
 * "2" meaning two seconds). Returns seconds, or null when it can't be read.
 */
export function parseDurationInput(raw: string): number | null {
  const s = raw
    .normalize("NFKC") // full-width digits and colons from a Japanese keyboard
    .trim()
    .toLowerCase()
    .replace(/,/g, ".")
    .replace(/時間半/g, "h30m")
    .replace(/時間/g, "h")
    .replace(/分/g, "m")
    .replace(/秒/g, "s");
  if (!s) return null;

  // h:mm or h:mm:ss
  const clock = s.match(/^(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?$/);
  if (clock) {
    const [, h, m, sec] = clock;
    if (Number(m) > 59 || (sec && Number(sec) > 59)) return null;
    return Number(h) * 3600 + Number(m) * 60 + Number(sec ?? 0);
  }

  // A bare number: minutes.
  if (/^\d+(\.\d+)?$/.test(s)) return Math.round(Number(s) * 60);

  // Unit-tagged parts: "1h 30m", "1.5h", "90min", "1h30" (trailing number = minutes).
  const re = /(\d+(?:\.\d+)?)\s*(hours|hour|hrs|hr|h|minutes|minute|mins|min|m|seconds|second|secs|sec|s)?/g;
  let total = 0;
  let matched = "";
  let sawUnit = false;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) {
    if (m[0] === "") {
      re.lastIndex++;
      continue;
    }
    const n = Number(m[1]);
    const unit = m[2];
    if (!unit) {
      // Only allowed as the trailing minutes of "1h30".
      if (!sawUnit) return null;
      total += n * 60;
    } else if (unit.startsWith("h")) total += n * 3600;
    else if (unit.startsWith("m")) total += n * 60;
    else total += n;
    sawUnit = sawUnit || Boolean(unit);
    matched += m[0];
  }
  // Everything that isn't whitespace must have been consumed by a part.
  if (matched.replace(/\s/g, "") !== s.replace(/\s/g, "")) return null;
  return sawUnit ? Math.round(total) : null;
}

/** Seconds back into the compact form the duration box shows: "45m", "1h", "1h 30m" (or "1時間30分"). */
export function formatDurationInput(seconds: number, locale: "en" | "ja" = "en"): string {
  const total = Math.max(0, Math.round(seconds / 60));
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (locale === "ja") return h === 0 ? `${m}分` : `${h}時間${m === 0 ? "" : `${m}分`}`;
  if (h === 0) return `${m}m`;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}
