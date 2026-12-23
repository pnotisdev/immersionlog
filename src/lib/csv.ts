/**
 * Spreadsheets run a cell that starts like this as a formula, in some languages the full-width
 * signs too. Text that already has the apostrophe counts as well, so taking one off is exact.
 */
const FORMULA_START = /^'*[=+\-@\t\r＝＋－＠]/;

/**
 * Wraps a field in quotes only when it needs it, doubling any internal quotes. RFC 4180.
 * Titles and notes can be another member's, so text that starts like a formula gets the
 * apostrophe that tells spreadsheets it's text. `fromCsvText` takes it off again.
 */
function escapeCsvField(value: unknown): string {
  if (value == null) return "";
  let s = value instanceof Date ? value.toISOString() : String(value);
  if (typeof value === "string" && FORMULA_START.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** A text cell as it was before `toCsv` marked it as text. */
export function fromCsvText(cell: string): string {
  return cell.startsWith("'") && FORMULA_START.test(cell.slice(1)) ? cell.slice(1) : cell;
}

/** Renders `rows` as a CSV string, columns in the given order regardless of key order in `rows`. */
export function toCsv<T extends Record<string, unknown>>(rows: T[], columns: (keyof T & string)[]): string {
  const header = columns.join(",");
  const lines = rows.map((row) => columns.map((c) => escapeCsvField(row[c])).join(","));
  return [header, ...lines].join("\r\n") + "\r\n";
}
