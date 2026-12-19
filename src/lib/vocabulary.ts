export const coverageFilters = ["Comfortable", "Comprehensible", "Challenging", "Stretch", "Studying"] as const;

export function parseWordList(text: string) {
  return [
    ...new Set(
      text
        .normalize("NFKC")
        .split(/[\s,、]+/)
        .filter((w) => w.length <= 48 && /^[ぁ-んァ-ヶ一-龯々ー]+$/.test(w)),
    ),
  ];
}

const KANA = /^[ぁ-ゖァ-ヺー]+$/;
const hiragana = (s: string) => s.replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));

export type WordMatcher = { size: number; find(word: string, reading?: string): string | undefined };

/**
 * Looks up caption words (dictionary forms) in a word list. Besides an exact match,
 * a word written in kana matches a listed word with that reading (わかる → 分かる), and
 * a kanji word matches a listed kana word with its reading (可愛い → かわいい).
 * `readings` gives hiragana readings of listed words that contain kanji.
 */
export function wordMatcher(list: string[], readings: Record<string, string> = {}): WordMatcher {
  const exact = new Set(list);
  const kana = new Map<string, string>();
  const byReading = new Map<string, string>();
  for (const w of list) {
    if (KANA.test(w)) kana.set(hiragana(w), w);
    else if (readings[w] && !byReading.has(readings[w])) byReading.set(readings[w], w);
  }
  return {
    size: exact.size,
    find(word, reading) {
      if (exact.has(word)) return word;
      if (KANA.test(word)) {
        const h = hiragana(word);
        return kana.get(h) ?? byReading.get(h);
      }
      return reading ? kana.get(reading) : undefined;
    },
  };
}

export function coverage(words: Record<string, number>, readings: Record<string, string>, known: WordMatcher, studying: WordMatcher) {
  let total = 0,
    matched = 0,
    missing = 0;
  const targets = new Set<string>();
  for (const [word, n] of Object.entries(words)) {
    total += n;
    if (known.find(word, readings[word])) matched += n;
    else {
      missing++;
      const target = studying.find(word, readings[word]);
      if (target) targets.add(target);
    }
  }
  const percent = total && known.size ? (matched * 100) / total : null;
  const band =
    percent == null ? null : percent >= 98 ? "Comfortable" : percent >= 95 ? "Comprehensible" : percent >= 90 ? "Challenging" : "Stretch";
  return { percent, band, targets: [...targets], missing, total };
}
