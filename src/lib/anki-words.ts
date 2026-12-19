/*
 * Word lists from Anki notes, read in the browser through AnkiConnect. Each note
 * type keeps its word in a different field, so the field is chosen per note type
 * and remembered in this browser.
 */
import { ankiInvoke, escapeAnkiDeckQuery, type AnkiInvokeOptions } from "./ankiconnect";
import { parseWordList } from "./vocabulary";

export const ANKI_FIELDS_KEY = "immersionlog:anki-fields:v1";

/** Note type → the field holding its word; "" leaves that note type out. */
export type FieldChoice = Record<string, string>;

/** A note with the words each of its fields gives. Known: one of its cards is mature. */
export type AnkiNote = { model: string; fields: string[]; known: boolean; terms: Record<string, string[]> };

export type NoteType = { model: string; fields: string[]; notes: number; field: string };

/** Words longer than this are phrases or sentences without punctuation. */
const MAX_WORD = 15;
/** More terms than this in one field is text, not a word with its variants. */
const MAX_TERMS = 4;
const BLOCK = /<\s*(?:br|\/?div|\/?p|\/?li|\/?tr|\/?h[1-6])\b[^>]*>/gi;
const SENTENCE = /[。.!?「」『』…]/;
const ENTITIES: Record<string, string> = { nbsp: " ", amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

function entity(_: string, name: string) {
  if (name[0] !== "#") return ENTITIES[name.toLowerCase()] ?? "";
  const code = name[1] === "x" || name[1] === "X" ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
  return code > 0 && code < 0x110000 ? String.fromCodePoint(code) : "";
}

/**
 * The Japanese words in a field's HTML. Line breaks and blocks separate words, readings
 * are dropped (Anki's 漢字[かんじ] furigana, with pitch accent as in 父[ちち;o,a], and
 * <ruby>), and lines that read as sentences are left out.
 */
export function ankiTerms(html: string): string[] {
  const text = html
    .replace(/<(rt|rp)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, "")
    .replace(/\[sound:[^\]]*\]/g, "")
    .replace(BLOCK, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, entity)
    .normalize("NFKC")
    // Anki's own furigana rule (the kanji: filter): an optional space, the base, the reading.
    .replace(/ ?([^ >\n[]+?)\[[^\]\n]*\]/g, "$1")
    .replace(/\[[^\]\n]*\]/g, "")
    // 勉強(する), 〜さん
    .replace(/\([^)\n]*\)/g, "")
    .replace(/[〜~]/g, "");
  const parts: string[] = [];
  for (const line of text.split("\n")) {
    if (!SENTENCE.test(line)) parts.push(...line.split(/[\s,、;:/|・]+/));
  }
  const terms = parseWordList(parts.join("\n")).filter((w) => w.length <= MAX_WORD);
  return terms.length > MAX_TERMS ? [] : terms;
}

const WORD_FIELD = /^(expression|word|vocab|vocabulary|vocab[-_ ]?kanji|vocabulary[-_ ]?kanji|target ?word|key|front|japanese|単語|語彙|表現|見出し語?)$/i;
const READING_FIELD = /reading|kana|furigana|pronunciation|読み|よみ/i;

/**
 * The field most likely to hold the word: the one where most notes give exactly one
 * word, helped by its name. Readings give one word too, so a reading field loses to
 * the word field, and a field of single kanji (a kanji deck) isn't a word field.
 */
export function guessField(fields: string[], notes: Pick<AnkiNote, "terms">[]): string {
  let best = "";
  let bestScore = 0;
  fields.forEach((field, i) => {
    const single = notes.map((n) => n.terms[field] ?? []).filter((t) => t.length === 1);
    if (!single.length || single.filter((t) => t[0].length === 1).length > single.length * 0.8) return;
    const score =
      single.length / notes.length + (WORD_FIELD.test(field.trim()) ? 0.25 : 0) - (READING_FIELD.test(field) ? 0.25 : 0) - i * 0.001;
    if (score > bestScore) [best, bestScore] = [field, score];
  });
  return bestScore >= 0.3 ? best : "";
}

/** The note types among the notes, most notes first, each with its saved or guessed field. */
export function noteTypes(notes: AnkiNote[], saved: FieldChoice = {}): NoteType[] {
  const byModel = new Map<string, AnkiNote[]>();
  for (const n of notes) {
    const group = byModel.get(n.model);
    if (group) group.push(n);
    else byModel.set(n.model, [n]);
  }
  return [...byModel]
    .map(([model, list]) => {
      const fields = list[0].fields;
      const choice = saved[model];
      const field = choice === "" || (choice && fields.includes(choice)) ? choice : guessField(fields, list);
      return { model, fields, notes: list.length, field };
    })
    .sort((a, b) => b.notes - a.notes || a.model.localeCompare(b.model));
}

/** Known from mature notes; Studying from the rest, minus anything already known. */
export function wordsFromNotes(notes: AnkiNote[], choice: FieldChoice) {
  const known = new Set<string>();
  const studying = new Set<string>();
  for (const n of notes) {
    const field = choice[n.model];
    if (!field) continue;
    for (const w of n.terms[field] ?? []) (n.known ? known : studying).add(w);
  }
  return { known: [...known], studying: [...studying].filter((w) => !known.has(w)) };
}

type NoteInfo = { noteId?: number | string; modelName?: string; fields?: Record<string, { value?: string; order?: number }> };

/**
 * Notes with a card in review: mature (21+ days) or reviewed but younger. New and
 * suspended cards are left out. Requests go one after another, since AnkiConnect can
 * drop one of a burst of parallel requests.
 */
export async function fetchAnkiNotes(opts: AnkiInvokeOptions & { deck?: string } = {}): Promise<AnkiNote[]> {
  const scope = opts.deck?.trim() ? `${escapeAnkiDeckQuery(opts.deck.trim())} ` : "";
  const ids = async (query: string) =>
    ((await ankiInvoke<unknown[]>("findNotes", { query }, opts)) ?? []).map(Number).filter(Number.isFinite);
  const mature = new Set(await ids(`${scope}-is:suspended prop:ivl>=21`));
  const young = (await ids(`${scope}-is:suspended -is:new prop:ivl<21`)).filter((id) => !mature.has(id));
  const all = [...mature, ...young];
  const notes: AnkiNote[] = [];
  for (let i = 0; i < all.length; i += 250) {
    // Mined notes carry glossaries and images, so a chunk can take a while to serialise.
    const info = await ankiInvoke<NoteInfo[]>("notesInfo", { notes: all.slice(i, i + 250) }, { ...opts, timeoutMs: 30_000 });
    for (const n of info ?? []) {
      if (!n?.fields || !n.modelName) continue; // a note deleted since findNotes
      const fields = Object.entries(n.fields).sort((a, b) => (a[1]?.order ?? 0) - (b[1]?.order ?? 0));
      notes.push({
        model: n.modelName,
        fields: fields.map(([name]) => name),
        known: mature.has(Number(n.noteId)),
        terms: Object.fromEntries(fields.map(([name, f]) => [name, ankiTerms(f?.value ?? "")])),
      });
    }
  }
  return notes;
}
