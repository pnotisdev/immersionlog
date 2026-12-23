import { MEDIA_TYPES, UNITS, type MediaType, type Unit } from "@/db/schema";
import { fromCsvText } from "./csv";
import { fromLocalInputValue } from "./dates";
import { parseDurationInput } from "./duration-parse";

export type CsvImportFormat = "immersionlog" | "toggl" | "generic";

export interface ParsedSessionRow {
  startedAt: Date;
  durationSeconds: number;
  mediaType: MediaType;
  label: string | null;
  amount: number | null;
  amountUnit: Unit | null;
  notes: string | null;
}

export interface CsvParseResult {
  format: CsvImportFormat;
  rows: ParsedSessionRow[];
  skipped: number;
}

const MAX_ROWS = 25_000;
const MIN_DURATION = 30;
const MAX_DURATION = 24 * 3600;
const EARLIEST_MS = Date.parse("2000-01-01T00:00:00Z");
const FUTURE_SLACK_MS = 5 * 60_000;

/** RFC-4180 CSV parser supporting quoted commas, escaped quotes, CRLF, and UTF-8 BOM. */
export function parseCsvMatrix(raw: string): string[][] {
  const text = raw.replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      field = "";
      if (row.some((c) => c.trim() !== "")) rows.push(row);
      row = [];
    } else {
      field += ch;
    }
  }
  row.push(field);
  if (row.some((c) => c.trim() !== "")) rows.push(row);
  return rows;
}

const MEDIA_ALIASES: Record<string, MediaType> = {
  anime: "anime",
  manga: "manga",
  ln: "light_novel",
  "light novel": "light_novel",
  "light_novel": "light_novel",
  vn: "visual_novel",
  "visual novel": "visual_novel",
  "visual_novel": "visual_novel",
  movie: "movie",
  film: "movie",
  series: "series",
  drama: "series",
  tv: "series",
  book: "book",
  novel: "book",
  "graded reader": "graded_reader",
  "graded_reader": "graded_reader",
  youtube: "youtube",
  yt: "youtube",
  video: "youtube",
  podcast: "podcast",
  audio: "podcast",
  "drama cd": "drama_cd",
  "drama_cd": "drama_cd",
  game: "game",
  vrchat: "vrchat",
  news: "news",
  reading: "other_reading",
  read: "other_reading",
  listening: "other_listening",
  listen: "other_listening",
  other: "other_reading",
};

export function inferMediaType(raw: string | undefined | null): MediaType {
  if (!raw) return "other_reading";
  const norm = raw.trim().toLowerCase();
  if ((MEDIA_TYPES as readonly string[]).includes(norm)) {
    return norm === "other" ? "other_reading" : (norm as MediaType);
  }
  if (MEDIA_ALIASES[norm]) return MEDIA_ALIASES[norm];
  for (const [k, v] of Object.entries(MEDIA_ALIASES)) {
    if (norm.includes(k)) return v;
  }
  return "other_reading";
}

function parseHmsDuration(raw: string): number | null {
  const s = raw.trim();
  const hms = /^(\d+):(\d{1,2}):(\d{1,2})$/.exec(s);
  if (hms) {
    return Number(hms[1]) * 3600 + Number(hms[2]) * 60 + Number(hms[3]);
  }
  if (/^\d+$/.test(s)) {
    const n = Number(s);
    // Plain integers >= 1000 in seconds columns are seconds; otherwise parseDurationInput treats as minutes.
    return n;
  }
  return parseDurationInput(s);
}

function parseUnit(raw: string | undefined): Unit | null {
  if (!raw) return null;
  const s = raw.trim().toLowerCase();
  if ((UNITS as readonly string[]).includes(s)) return s as Unit;
  if (s === "ep" || s === "episode") return "episodes";
  if (s === "ch" || s === "chapter") return "chapters";
  if (s === "vol" || s === "volume") return "volumes";
  if (s === "p" || s === "page") return "pages";
  if (s === "char" || s === "chars" || s === "character") return "characters";
  if (s === "word") return "words";
  return null;
}

function parseTimestamp(dateStr: string, timeStr: string | undefined, tz: string): Date | null {
  const d = dateStr.trim();
  if (!d) return null;
  if (timeStr && timeStr.trim()) {
    const t = timeStr.trim().slice(0, 5);
    if (/^\d{4}-\d{2}-\d{2}$/.test(d) && /^\d{2}:\d{2}$/.test(t)) {
      const parsed = fromLocalInputValue(`${d}T${t}`, tz);
      return Number.isNaN(parsed.getTime()) ? null : parsed;
    }
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(d)) {
    const parsed = fromLocalInputValue(`${d}T12:00`, tz);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  const parsed = new Date(d);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/**
 * Parses immersionlog CSV exports, Toggl Track Detailed CSVs, or generic/bot immersion CSVs.
 * Pure and timezone-aware so naive local dates align with the user's own calendar days.
 */
export function parseSessionsCsv(csvText: string, tz = "UTC", nowMs = Date.now()): CsvParseResult {
  const matrix = parseCsvMatrix(csvText);
  if (matrix.length < 2) return { format: "generic", rows: [], skipped: 0 };

  const headers = matrix[0].map((h) => h.trim().toLowerCase());
  const idx = (...names: string[]) => headers.findIndex((h) => names.includes(h));

  const isImmersionlog = idx("duration_seconds") !== -1 && (idx("date") !== -1 || idx("started_at") !== -1);
  const isToggl = idx("start date") !== -1 && idx("duration") !== -1;
  const format: CsvImportFormat = isImmersionlog ? "immersionlog" : isToggl ? "toggl" : "generic";

  const dateCol = idx("started_at", "date", "start date", "timestamp", "day");
  const timeCol = idx("start time", "time");
  const durSecCol = idx("duration_seconds", "seconds");
  const durMinCol = idx("minutes", "duration_minutes");
  const durCol = idx("duration");
  const typeCol = idx("media_type", "type", "medium", "category", "project");
  const titleCol = idx("title", "label", "description", "media", "name");
  const tagsCol = idx("tags");
  const amountCol = idx("amount", "characters", "chars", "pages", "episodes");
  const unitCol = idx("amount_unit", "unit");
  const notesCol = idx("notes", "note");

  if (dateCol === -1 || (durSecCol === -1 && durMinCol === -1 && durCol === -1)) {
    return { format, rows: [], skipped: matrix.length - 1 };
  }

  const rows: ParsedSessionRow[] = [];
  let skipped = 0;

  for (let i = 1; i < matrix.length && rows.length < MAX_ROWS; i++) {
    const cols = matrix[i];
    const startedAt = parseTimestamp(cols[dateCol] ?? "", timeCol !== -1 ? cols[timeCol] : undefined, tz);
    if (!startedAt || startedAt.getTime() < EARLIEST_MS) {
      skipped++;
      continue;
    }

    let durationSeconds: number | null = null;
    if (durSecCol !== -1 && cols[durSecCol]?.trim()) {
      const n = Number(cols[durSecCol].trim());
      durationSeconds = Number.isFinite(n) ? Math.round(n) : null;
    } else if (durMinCol !== -1 && cols[durMinCol]?.trim()) {
      const n = Number(cols[durMinCol].trim());
      durationSeconds = Number.isFinite(n) ? Math.round(n * 60) : null;
    } else if (durCol !== -1 && cols[durCol]?.trim()) {
      const raw = cols[durCol].trim();
      durationSeconds = /^\d+$/.test(raw) ? Number(raw) * 60 : parseHmsDuration(raw);
    }

    if (
      durationSeconds == null ||
      durationSeconds < MIN_DURATION ||
      durationSeconds > MAX_DURATION ||
      startedAt.getTime() + durationSeconds * 1000 > nowMs + FUTURE_SLACK_MS
    ) {
      skipped++;
      continue;
    }

    const rawType = (typeCol !== -1 ? cols[typeCol] : undefined) || (tagsCol !== -1 ? cols[tagsCol] : undefined);
    const mediaType = inferMediaType(rawType);
    const rawLabel = titleCol !== -1 ? fromCsvText(cols[titleCol]?.trim() ?? "") : "";
    const label = rawLabel ? rawLabel.slice(0, 200) : null;

    let amount: number | null = null;
    let amountUnit: Unit | null = unitCol !== -1 ? parseUnit(cols[unitCol]) : null;
    if (amountCol !== -1 && cols[amountCol]?.trim()) {
      const n = Math.floor(Number(cols[amountCol].trim()));
      if (Number.isFinite(n) && n > 0) {
        amount = n;
        if (!amountUnit) {
          const headerName = headers[amountCol];
          if (headerName === "characters" || headerName === "chars") amountUnit = "characters";
          else if (headerName === "pages") amountUnit = "pages";
          else if (headerName === "episodes") amountUnit = "episodes";
        }
      }
    }
    if (amount != null && !amountUnit) amount = null;

    const rawNotes = notesCol !== -1 ? fromCsvText(cols[notesCol]?.trim() ?? "") : "";
    const notes = rawNotes ? rawNotes.slice(0, 5000) : null;

    rows.push({ startedAt, durationSeconds, mediaType, label, amount, amountUnit, notes });
  }

  return { format, rows, skipped };
}
