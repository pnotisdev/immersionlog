/**
 * Offline JPDB import (`pnpm import:jpdb <file>`, scripts/import-jpdb-file.ts): reads a
 * local JSON or CSV file the operator is authorized to use and upserts jpdb_decks.
 * Never touches the network: jpdb.io's terms forbid automated access, so this app only
 * ever links out to it (src/lib/sources/jpdb.ts), and ENABLE_JPDB still governs that.
 *
 * Accepted rows (JSON array of objects, or CSV with a header row; keys case- and
 * underscore-insensitive):
 *   url            https://jpdb.io/<type>/<id>[/<slug>]   (or mediaType + jpdbId)
 *   title          required
 *   titleNative    optional
 *   difficulty     optional number, 0–100
 *   characterCount, uniqueWords, uniqueKanji   optional non-negative integers
 */
import "server-only";
import { sql } from "drizzle-orm";
import type { Db } from "@/db";
import { jpdbDecks } from "@/db/schema";
import { parseCsvMatrix } from "@/lib/csv-import";
import { parseJpdbUrl } from "@/lib/sources/jpdb";

export type JpdbRow = typeof jpdbDecks.$inferInsert;

const ALIASES: Record<string, keyof JpdbRow | "jpdbId" | "mediaType"> = {
  url: "url",
  link: "url",
  title: "title",
  name: "title",
  titlenative: "titleNative",
  nativetitle: "titleNative",
  japanesetitle: "titleNative",
  difficulty: "difficulty",
  charactercount: "characterCount",
  characters: "characterCount",
  length: "characterCount",
  uniquewords: "uniqueWords",
  uniquekanji: "uniqueKanji",
  mediatype: "mediaType",
  type: "mediaType",
  jpdbid: "jpdbId",
  id: "jpdbId",
};

const normKey = (k: string) => k.toLowerCase().replace(/[\s_-]/g, "");
const PATH = /^\/([a-z-]+)\/(\d{1,9})(?:\/|$)/;

function count(v: unknown): number | null | "invalid" {
  if (v == null || v === "") return null;
  const n = typeof v === "number" ? v : Number(String(v).replace(/[,_\s]/g, ""));
  return Number.isInteger(n) && n >= 0 && n <= 2_147_483_647 ? n : "invalid";
}

export interface JpdbParseResult {
  rows: JpdbRow[];
  errors: string[];
}

/** Validate already-decoded records (JSON objects or CSV rows keyed by header). Pure. */
export function validateJpdbRecords(records: Record<string, unknown>[], now = new Date()): JpdbParseResult {
  const rows = new Map<string, JpdbRow>();
  const errors: string[] = [];
  records.forEach((raw, i) => {
    const line = `row ${i + 1}`;
    if (!raw || typeof raw !== "object") return void errors.push(`${line}: not an object`);
    const r: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(raw)) {
      const key = ALIASES[normKey(k)];
      if (key) r[key] = typeof v === "string" ? v.trim() : v;
    }

    let url: string | null = null;
    if (typeof r.url === "string" && r.url) url = parseJpdbUrl(r.url);
    else if (typeof r.mediaType === "string" && r.mediaType && r.jpdbId != null && r.jpdbId !== "") url = parseJpdbUrl(`https://jpdb.io/${r.mediaType}/${r.jpdbId}`);
    if (!url) return void errors.push(`${line}: needs a jpdb.io media page url (or mediaType + jpdbId)`);
    const m = PATH.exec(new URL(url).pathname)!;

    const title = typeof r.title === "string" ? r.title.slice(0, 500) : "";
    if (!title) return void errors.push(`${line}: missing title`);

    let difficulty: number | null = null;
    if (r.difficulty != null && r.difficulty !== "") {
      difficulty = Number(r.difficulty);
      if (!Number.isFinite(difficulty) || difficulty < 0 || difficulty > 100) return void errors.push(`${line}: difficulty must be a number between 0 and 100`);
    }
    const characterCount = count(r.characterCount);
    const uniqueWords = count(r.uniqueWords);
    const uniqueKanji = count(r.uniqueKanji);
    if (characterCount === "invalid" || uniqueWords === "invalid" || uniqueKanji === "invalid") return void errors.push(`${line}: counts must be non-negative integers`);

    const row: JpdbRow = {
      mediaType: m[1],
      jpdbId: Number(m[2]),
      url,
      title,
      titleNative: typeof r.titleNative === "string" && r.titleNative ? r.titleNative.slice(0, 500) : null,
      difficulty,
      characterCount,
      uniqueWords,
      uniqueKanji,
      importedAt: now,
    };
    rows.set(`${row.mediaType}/${row.jpdbId}`, row); // later duplicates win
  });
  return { rows: [...rows.values()], errors };
}

/** Decode a file's text as JSON (array, or { data: [...] }) or CSV. Pure. */
export function parseJpdbFile(text: string, format: "json" | "csv"): JpdbParseResult {
  if (format === "json") {
    let data: unknown;
    try {
      data = JSON.parse(text);
    } catch (err) {
      return { rows: [], errors: [`not valid JSON: ${err instanceof Error ? err.message : err}`] };
    }
    const list = Array.isArray(data) ? data : data && typeof data === "object" && Array.isArray((data as { data?: unknown }).data) ? (data as { data: unknown[] }).data : null;
    if (!list) return { rows: [], errors: ["JSON must be an array of objects (or { data: [...] })"] };
    return validateJpdbRecords(list as Record<string, unknown>[]);
  }
  const [header, ...lines] = parseCsvMatrix(text).filter((r) => r.some((c) => c.trim()));
  if (!header) return { rows: [], errors: ["empty CSV"] };
  return validateJpdbRecords(lines.map((cells) => Object.fromEntries(header.map((h, i) => [h, cells[i] ?? ""]))));
}

export async function upsertJpdbRows(db: Db, rows: JpdbRow[]): Promise<number> {
  for (let i = 0; i < rows.length; i += 500) {
    await db
      .insert(jpdbDecks)
      .values(rows.slice(i, i + 500))
      .onConflictDoUpdate({
        target: [jpdbDecks.mediaType, jpdbDecks.jpdbId],
        set: {
          url: sql`excluded.url`,
          title: sql`excluded.title`,
          titleNative: sql`excluded.title_native`,
          difficulty: sql`excluded.difficulty`,
          characterCount: sql`excluded.character_count`,
          uniqueWords: sql`excluded.unique_words`,
          uniqueKanji: sql`excluded.unique_kanji`,
          importedAt: sql`excluded.imported_at`,
        },
      });
  }
  return rows.length;
}
