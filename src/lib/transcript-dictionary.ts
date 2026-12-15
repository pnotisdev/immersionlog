/**
 * Pure Japanese dictionary & JLPT classification helpers backed by KANJIDIC2
 * (src/lib/kanji/data.json), a high-frequency spoken Japanese core lexicon, and verified
 * Immersionlog grammar point patterns. Intended for server-side & test execution only.
 */
import kanjiData from "./kanji/data.json";
import type { Kanji } from "./kanji/readings";

export type VocabTier = "n5" | "n4" | "n3" | "n2" | "n1" | "beyond";

const KANJI_LIST = kanjiData as Kanji[];
const KANJI_BY_CHAR = new Map<string, Kanji>(KANJI_LIST.map((k) => [k.c, k]));

const KANJI_RE = /[\u4E00-\u9FFF\u3400-\u4DBF々]/g;
const KANA_ONLY_RE = /^[\u3040-\u309F\u30A0-\u30FFー]+$/;
const HAS_JP_LETTER_RE = /[\u3040-\u309F\u30A0-\u30FF\u4E00-\u9FFF\u3400-\u4DBF]/;

/**
 * Primary reading mora estimate per KANJIDIC2 character (used when estimating mora
 * rate for kanjified transcripts).
 */
export function estimateKanjiMora(ch: string): number {
  const entry = KANJI_BY_CHAR.get(ch);
  if (!entry) return 2;
  const firstReading = (entry.on[0] ?? entry.kun[0] ?? "").replace(/[-.]/g, "");
  if (!firstReading) return 2;
  const baseKana = firstReading.replace(/[ゃゅょぁぃぅぇぉャュョァィゥェォ]/g, "");
  return Math.max(1, Math.min(3, baseKana.length || 2));
}

export function lookupKanji(ch: string): Kanji | undefined {
  return KANJI_BY_CHAR.get(ch);
}

/** Curated spoken & everyday core vocabulary that learners meet early (N5/N4/N3), even when written in kana. */
const N5_CORE = new Set([
  "私", "わたし", "僕", "ぼく", "俺", "おれ", "あなた", "彼", "彼女", "人", "ひと", "方", "みんな", "誰", "だれ",
  "これ", "それ", "あれ", "どれ", "この", "その", "あの", "どの", "ここ", "そこ", "あそこ", "どこ", "今", "今日",
  "明日", "昨日", "毎日", "今年", "去年", "来年", "時間", "時", "分", "年", "月", "日", "週", "朝", "昼", "夜",
  "一", "二", "三", "四", "五", "六", "七", "八", "九", "十", "百", "千", "万", "円", "何", "なん", "なに",
  "する", "した", "して", "します", "した", "ない", "ある", "いる", "なる", "いく", "行く", "くる", "来る",
  "見る", "みる", "聞く", "きく", "話す", "はなす", "言う", "いう", "読む", "よむ", "書く", "かく", "食べる", "たべる",
  "飲む", "のむ", "買う", "かう", "作る", "つくる", "知る", "しる", "思う", "おもう", "分かる", "わかる", "できる",
  "使う", "つかう", "持つ", "もつ", "待つ", "まつ", "入る", "はいる", "出る", "でる", "帰る", "かえる", "休む", "やすむ",
  "いい", "よい", "悪い", "大きい", "小さい", "多い", "少ない", "新しい", "古い", "長い", "短い", "高い", "安い",
  "好き", "すき", "嫌い", "日本", "日本語", "英語", "先生", "学生", "友達", "家族", "家", "学校", "会社", "駅",
  "店", "部屋", "本", "水", "食べ物", "車", "電車", "電話", "映画", "音楽", "言葉", "名前", "気", "目", "手", "口",
  "はい", "ええ", "うん", "いいえ", "ううん", "もう", "まだ", "とても", "ちょっと", "たくさん", "いつも", "よく",
  "時々", "そして", "でも", "しかし", "だから", "それで", "あと", "また", "もっと", "一番", "一緒", "本当に",
  "は", "が", "を", "に", "で", "へ", "と", "も", "の", "から", "まで", "より", "ね", "よ", "か", "な", "わ", "さ",
  "です", "ます", "だ", "た", "て", "で", "こと", "もの", "ため", "ほう", "よう", "さん", "くん", "ちゃん",
]);

const N4_CORE = new Set([
  "始まる", "始める", "終わる", "決める", "決まる", "調べる", "考える", "思い出す", "忘れる", "覚える", "続ける",
  "変わる", "変える", "見つける", "見つかる", "集める", "集まる", "選ぶ", "比べる", "手伝う", "説明する", "紹介",
  "準備", "予約", "経験", "必要", "大切", "大事", "大丈夫", "便利", "簡単", "複雑", "特別", "普通", "最近", "将来",
  "世界", "文化", "社会", "生活", "仕事", "趣味", "旅行", "料理", "意味", "理由", "場所", "機会", "約束", "気持ち",
  "すごい", "すごく", "面白い", "楽しい", "嬉しい", "悲しい", "難しい", "優しい", "厳しい", "危ない", "忙しい",
  "たぶん", "きっと", "ぜひ", "やっぱり", "やはり", "ほとんど", "だいたい", "ずいぶん", "特に", "急に", "だんだん",
  "もし", "たとえば", "それに", "それでは", "ところで", "なぜ", "どうして", "どのくらい", "ぐらい", "くらい", "ばかり",
  "だけ", "しか", "はず", "つもり", "よう", "そう", "みたい", "らしい", "ほど", "って", "という",
]);

const N3_CORE = new Set([
  "動画", "チャンネル", "登録", "コメント", "視聴", "再生", "配信", "投稿", "字幕", "画面", "音声", "話題", "内容",
  "感想", "おすすめ", "紹介", "解説", "まとめ", "ポイント", "コツ", "表現", "発音", "単語", "文法", "練習", "勉強",
  "理解", "確認", "注意", "注意する", "意識", "工夫", "変化", "成長", "挑戦", "目標", "結果", "原因", "影響", "関係",
  "状態", "状況", "方法", "手段", "問題", "解決", "判断", "評価", "印象", "雰囲気", "感覚", "イメージ", "パターン",
  "実際", "実は", "ちなみに", "要するに", "つまり", "なるほど", "せっかく", "まさか", "さすが", "なかなか", "一応",
  "意外と", "結構", "かなり", "わりと", "多少", "むしろ", "かえって", "とにかく", "とりあえず", "それぞれ", "お互い",
]);

const SUFFIX_RE = /(?:ませんでした|ました|ません|ている|ていた|てる|てた|てみる|ていく|てくる|ない|なかった|かった|くない|くなかった|ます|って|て|で|た|だ|ば|たら|なら|れる|られる|せる|させる|よう|そう)$/;

function lookupLexiconTier(surface: string): VocabTier | null {
  if (N5_CORE.has(surface)) return "n5";
  if (N4_CORE.has(surface)) return "n4";
  if (N3_CORE.has(surface)) return "n3";
  const stem = surface.replace(SUFFIX_RE, "");
  if (stem && stem !== surface) {
    for (const suffix of ["", "る", "う", "く", "ぐ", "す", "つ", "ぬ", "ぶ", "む", "い"]) {
      const cand = stem + suffix;
      if (N5_CORE.has(cand)) return "n5";
      if (N4_CORE.has(cand)) return "n4";
      if (N3_CORE.has(cand)) return "n3";
    }
  }
  return null;
}

const KANJI_JLPT_TO_TIER: Record<number, VocabTier> = {
  5: "n5",
  4: "n4",
  3: "n3",
  2: "n2",
  1: "n1",
};

const TIER_RANK: Record<VocabTier, number> = {
  n5: 1,
  n4: 2,
  n3: 3,
  n2: 4,
  n1: 5,
  beyond: 6,
};

export interface ClassifiedToken {
  tier: VocabTier;
  kanjiChars: string[];
  gloss?: string;
}

/**
 * Classifies one Japanese word-like segment using:
 * 1) High-frequency core spoken lexicon (+ simple inflection stemming)
 * 2) KANJIDIC2 JLPT level (taking the hardest constituent kanji)
 * 3) Hyogai kanji outside joyo -> `beyond`, or katakana/kana heuristics.
 */
export function classifyJapaneseToken(surface: string): ClassifiedToken | null {
  if (!HAS_JP_LETTER_RE.test(surface)) return null;
  const kanjiMatches = surface.match(KANJI_RE) ?? [];
  const kanjiChars = kanjiMatches.filter((c) => c !== "々");

  const lexTier = lookupLexiconTier(surface);
  if (lexTier) {
    return { tier: lexTier, kanjiChars };
  }

  if (kanjiChars.length > 0) {
    let worstRank = 0;
    let worstTier: VocabTier = "n3";
    let gloss: string | undefined;

    for (const ch of kanjiChars) {
      const entry = KANJI_BY_CHAR.get(ch);
      if (!entry) {
        worstRank = TIER_RANK.beyond;
        worstTier = "beyond";
        continue;
      }
      if (!gloss && entry.m.length > 0) gloss = entry.m[0];
      const tier = entry.n ? KANJI_JLPT_TO_TIER[entry.n] : entry.g <= 3 ? "n4" : entry.g <= 6 ? "n3" : "n2";
      if (TIER_RANK[tier] > worstRank) {
        worstRank = TIER_RANK[tier];
        worstTier = tier;
      }
    }
    if (kanjiChars.length >= 2) {
      const glossParts = kanjiChars
        .map((ch) => KANJI_BY_CHAR.get(ch)?.m[0])
        .filter((m): m is string => Boolean(m));
      if (glossParts.length > 0) gloss = glossParts.slice(0, 3).join(" + ");
    }
    return { tier: worstTier, kanjiChars, gloss };
  }

  // Kana-only words not in the core lexicon: short hiragana/katakana -> N4/N3, long katakana loanwords -> N3/N2.
  if (KANA_ONLY_RE.test(surface)) {
    const isKatakana = /^[\u30A0-\u30FFー]+$/.test(surface);
    if (isKatakana) {
      return { tier: surface.length >= 6 ? "n2" : "n3", kanjiChars: [] };
    }
    return { tier: surface.length <= 3 ? "n4" : "n3", kanjiChars: [] };
  }

  return { tier: "n3", kanjiChars: [] };
}

export interface GrammarMatcherRule {
  id: string;
  deckId: "n5" | "n4" | "n3" | "n2" | "n1";
  title: string;
  pattern: RegExp;
}

/**
 * Verified Immersionlog grammar point IDs (checked against src/lib/grammar/decks/*).
 * High-precision spoken & video patterns designed to minimize false positives.
 */
export const TRANSCRIPT_GRAMMAR_RULES: readonly GrammarMatcherRule[] = [
  // N5
  { id: "n5-tai", deckId: "n5", title: "〜たい", pattern: /[一-龯ぁ-ん]たい(?:です|と|けど|から|し|[。！？\s]|$)/g },
  { id: "n5-nagara", deckId: "n5", title: "〜ながら", pattern: /[ぁ-ん]ながら/g },
  { id: "n5-hou-ga-ii", deckId: "n5", title: "〜ほうがいい", pattern: /(?:ほうが|方が)(?:いい|よい)/g },
  { id: "n5-tsumori", deckId: "n5", title: "〜つもり", pattern: /(?:る|ない)つもり/g },
  { id: "n5-shika-nai", deckId: "n5", title: "しか〜ない", pattern: /しか[^\n。！？]{1,20}(?:ない|ません)/g },
  // N4
  { id: "n4-node", deckId: "n4", title: "〜ので", pattern: /(?:ので|んで)[、,\s]/g },
  { id: "n4-noni", deckId: "n4", title: "〜のに", pattern: /[ぁ-んた]のに[、,。！？\s]/g },
  { id: "n4-koto-ga-aru", deckId: "n4", title: "〜ることがある", pattern: /(?:ことがある|ことがあります|ことがあった)/g },
  { id: "n4-tokoro", deckId: "n4", title: "〜ところ", pattern: /(?:るところ|ているところ|たところ)/g },
  { id: "n4-naito", deckId: "n4", title: "〜ないと・〜なきゃ", pattern: /(?:ないと|なきゃ(?:いけない|ならない|だめ)?)/g },
  { id: "n4-ba-yokatta", deckId: "n4", title: "〜ばよかった", pattern: /(?:ればよかった|たらよかった)/g },
  // N3
  { id: "n3-sekkaku", deckId: "n3", title: "せっかく", pattern: /せっかく/g },
  { id: "n3-masaka", deckId: "n3", title: "まさか", pattern: /まさか/g },
  { id: "n3-sasuga", deckId: "n3", title: "さすが", pattern: /(?:さすが|流石)/g },
  { id: "n3-nakanaka", deckId: "n3", title: "なかなか", pattern: /なかなか/g },
  { id: "n3-okage-de", deckId: "n3", title: "〜おかげで", pattern: /(?:おかげで|おかげだ|お陰で)/g },
  { id: "n3-sei-de", deckId: "n3", title: "〜せいで・〜せいか", pattern: /(?:せいで|せいだ|せいか)/g },
  { id: "n3-wari-ni", deckId: "n3", title: "〜わりに", pattern: /(?:わりに|割に)/g },
  { id: "n3-yappari", deckId: "n3", title: "やはり・やっぱり", pattern: /(?:やっぱり|やはり)/g },
  { id: "n3-tame-reason", deckId: "n3", title: "〜ため(に)", pattern: /(?:そのため|そのためには|ために)/g },
  // N2
  { id: "n2-youyaku", deckId: "n2", title: "ようやく", pattern: /(?:ようやく|漸く)/g },
  { id: "n2-wazawaza", deckId: "n2", title: "わざわざ", pattern: /(?:わざわざ|態々)/g },
  { id: "n2-iwayuru", deckId: "n2", title: "いわゆる", pattern: /(?:いわゆる|所謂)/g },
  { id: "n2-douyara", deckId: "n2", title: "どうやら", pattern: /どうやら/g },
  { id: "n2-kaette", deckId: "n2", title: "かえって", pattern: /(?:かえって|却って)/g },
  { id: "n2-mono-no", deckId: "n2", title: "〜ものの", pattern: /(?:ものの|とはいうものの)/g },
  { id: "n2-dokoro-ka", deckId: "n2", title: "〜どころか", pattern: /どころか/g },
  { id: "n2-ni-sugi-nai", deckId: "n2", title: "〜にすぎない", pattern: /(?:にすぎない|に過ぎない|にすぎません)/g },
  // N1
  { id: "n1-aete", deckId: "n1", title: "あえて", pattern: /(?:あえて|敢えて)/g },
  { id: "n1-tekkiri", deckId: "n1", title: "てっきり", pattern: /てっきり/g },
  { id: "n1-mohaya", deckId: "n1", title: "もはや", pattern: /もはや/g },
  { id: "n1-karoujite", deckId: "n1", title: "かろうじて", pattern: /(?:かろうじて|辛うじて)/g },
  { id: "n1-mashite", deckId: "n1", title: "まして(や)", pattern: /(?:ましてや|まして)/g },
  { id: "n1-to-iedomo", deckId: "n1", title: "〜といえども", pattern: /(?:といえども|と言えども)/g },
  { id: "n1-to-omoikiya", deckId: "n1", title: "〜と思いきや", pattern: /(?:と思いきや|とおもいきや)/g },
];
