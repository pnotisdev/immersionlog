import "server-only";
import { spawn, type ChildProcess } from "node:child_process";
import os from "node:os";
import path from "node:path";

/**
 * Caption words in dictionary form, plus kana readings, for matching against a
 * learner's word list. Intl.Segmenter splits 行きました into 行き|ま|した and counts
 * particles as words, so a list of dictionary forms could never cover a video.
 *
 * kuromoji (IPADIC) does the analysis, but its dictionary takes about 330 MB once
 * loaded. It runs in a child process that exits after a short idle period, so the
 * app only carries that while captions or word lists are being processed. (A worker
 * thread kept 230 MB+ in the app's own process after it stopped.)
 */
const CHILD_SOURCE = String.raw`
const path = require("node:path");
const dir = process.env.KUROMOJI_DIR;
const kuromoji = require(dir);
const ready = new Promise((resolve, reject) =>
  kuromoji.builder({ dicPath: path.join(dir, "dict") }).build((err, t) => (err ? reject(err) : resolve(t))),
);
process.on("disconnect", () => process.exit(0));
// Grammar, punctuation, fillers and interjections, names and numbers are not
// vocabulary a learner lists, so they are left out of the counts.
const SKIP_POS = new Set(["助詞", "助動詞", "記号", "フィラー", "感動詞", "接頭詞", "その他"]);
const SKIP_DETAIL = new Set(["非自立", "接尾", "数", "固有名詞", "特殊"]);
const JAPANESE = /[ぁ-ゖァ-ヺ一-龯々]/;
const KANA = /^[ぁ-ゖァ-ヺー]+$/;
const hira = (s) => s.replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));

function wordOf(t) {
  if (SKIP_POS.has(t.pos) || SKIP_DETAIL.has(t.pos_detail_1)) return null;
  const w = t.basic_form && t.basic_form !== "*" ? t.basic_form : t.surface_form;
  return w.length <= 48 && JAPANESE.test(w) ? w : null;
}
function readingOf(tk, word) {
  if (KANA.test(word)) return null;
  let out = "";
  for (const t of tk.tokenize(word)) {
    const r = t.reading && t.reading !== "*" ? t.reading : KANA.test(t.surface_form) ? t.surface_form : null;
    if (!r) return null;
    out += r;
  }
  return hira(out);
}
function readings(tk, words) {
  const out = {};
  for (const w of words) {
    const r = readingOf(tk, w);
    if (r) out[w] = r;
  }
  return out;
}

process.on("message", async ({ id, op, input }) => {
  try {
    const tk = await ready;
    let result;
    if (op === "words") {
      const words = {};
      // kuromoji builds one lattice per sentence; caption lines often lack 。, so feed
      // it line by line, in pieces of at most 1,000 characters, to keep long transcripts
      // from becoming one huge lattice.
      for (const line of input.normalize("NFKC").slice(0, 500000).match(/[^\n]{1,1000}/g) || []) {
        if (!line.trim()) continue;
        for (const t of tk.tokenize(line)) {
          const w = wordOf(t);
          if (w) words[w] = (words[w] || 0) + 1;
        }
      }
      result = { words, readings: readings(tk, Object.keys(words)) };
    } else if (op === "readings") {
      result = readings(tk, input);
    } else throw new Error("Unknown op " + op);
    process.send({ id, result });
  } catch (err) {
    process.send({ id, error: String((err && err.message) || err) });
  }
});
`;

const IDLE_MS = 30_000;
type Pending = { resolve: (v: unknown) => void; reject: (e: Error) => void };
let child: ChildProcess | null = null;
let idleTimer: NodeJS.Timeout | undefined;
let seq = 0;
const pending = new Map<number, Pending>();

function failAll(err: Error) {
  for (const p of pending.values()) p.reject(err);
  pending.clear();
}

function getChild() {
  if (child) return child;
  // Plain CommonJS outside the bundle; kuromoji is resolved from the app root at runtime.
  // The environment is limited to what it needs, so the app's secrets stay out of it.
  const c: ChildProcess = spawn(process.execPath, ["-e", CHILD_SOURCE], {
    stdio: ["ignore", "inherit", "inherit", "ipc"],
    env: { NODE_ENV: process.env.NODE_ENV, KUROMOJI_DIR: path.join(process.cwd(), "node_modules", "kuromoji") },
  });
  c.unref();
  c.channel?.unref();
  // Captions can wait: page requests come first on a shared CPU.
  if (c.pid) os.setPriority(c.pid, os.constants.priority.PRIORITY_BELOW_NORMAL);
  c.on("message", ({ id, result, error }: { id: number; result?: unknown; error?: string }) => {
    const p = pending.get(id);
    pending.delete(id);
    if (error) p?.reject(new Error(error));
    else p?.resolve(result);
  });
  c.on("error", (err) => {
    if (child !== c) return;
    child = null;
    failAll(err);
  });
  c.on("exit", () => {
    if (child !== c) return;
    child = null;
    failAll(new Error("Japanese tokenizer stopped"));
  });
  child = c;
  return c;
}

async function call<T>(op: string, input: unknown): Promise<T> {
  clearTimeout(idleTimer);
  const c = getChild();
  const id = ++seq;
  try {
    return await new Promise<T>((resolve, reject) => {
      pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
      c.send({ id, op, input }, (err) => {
        if (!err) return;
        pending.delete(id);
        reject(err);
      });
    });
  } finally {
    if (!pending.size) {
      clearTimeout(idleTimer);
      idleTimer = setTimeout(() => {
        if (pending.size || child !== c) return;
        child = null;
        c.kill();
      }, IDLE_MS);
      idleTimer.unref();
    }
  }
}

/** Content words in dictionary form with their counts, and hiragana readings of the ones written with kanji. */
export function contentWords(text: string) {
  if (!/[ぁ-ゖァ-ヺ一-龯々]/.test(text)) return Promise.resolve({ words: {}, readings: {} });
  return call<{ words: Record<string, number>; readings: Record<string, string> }>("words", text);
}

/** Hiragana readings of the given words that are written with kanji. */
export function wordReadings(words: string[]) {
  if (!words.some((w) => /[一-龯々]/.test(w))) return Promise.resolve({} as Record<string, string>);
  return call<Record<string, string>>("readings", words);
}
