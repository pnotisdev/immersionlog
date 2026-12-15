import "server-only";
import { and, asc, eq, isNull } from "drizzle-orm";
import { db as defaultDb, type Db } from "@/db";
import { jitenDecks, type MediaType } from "@/db/schema";
import { cacheGet, cacheSet } from "@/lib/cache-store";
import { jlptBandForDifficulty, speechPaceLabel, type JlptBand } from "@/lib/difficulty-elo";
import { JITEN_TYPE_PLURAL } from "@/lib/learner-picks";
import { TYPE_TO_JITEN } from "@/lib/sources/jiten-deck";
import type { JitenStats } from "@/lib/sources/types";

export interface LinguisticAxis {
  key: string;
  label: string;
  valueLabel: string;
  percentile: number | null;
  detail?: string;
}

export interface RegisterClue {
  tag: string;
  note?: string;
}

export interface SubDeckPoint {
  deckId: number;
  title: string;
  difficulty: number | null;
  characterCount: number | null;
  uniqueKanji: number | null;
  speechSpeed: number | null;
}

export interface LinguisticProfile {
  deckId: number;
  jitenType: number;
  typePlural: string;
  difficultyRaw: number | null;
  jlptBand: JlptBand | null;
  easierThan: number | null;
  slowerThan: number | null;
  axes: LinguisticAxis[];
  registerClues: RegisterClue[];
  subDecks: SubDeckPoint[];
}

interface CohortSamples {
  difficulties: number[];
  kanjis: number[];
  uniqueWords: number[];
  sentenceLengths: number[];
  dialogues: number[];
  speechSpeeds: number[];
}

const COHORT_TTL_MS = 6 * 60 * 60 * 1000;
const SPOKEN_TYPES = new Set([1, 2, 3, 10, 11]);
const EXCLUDED_CLUE_TAGS = new Set(["Nudity", "Incest", "Not Originally JP", "Adult", "Hentai", "Erotica"]);

const REGISTER_NOTES: Record<string, string> = {
  Historical: "archaic & keigo vocab",
  Samurai: "archaic & honorific register",
  "Sci-Fi": "technical compounds",
  Mecha: "technical & military terms",
  Military: "specialized terminology",
  Mystery: "formal & deductive prose",
  Detective: "investigative & legal vocab",
  "Slice of Life": "everyday conversational speech",
  School: "casual teen & school slang",
  Comedy: "wordplay & fast banter",
  Fantasy: "invented & katakana terms",
  Magic: "archaic & fantasy compounds",
  Sports: "competitive & team jargon",
  Music: "performance & studio terms",
  Medical: "clinical & anatomy kanji",
  Workplace: "keigo & office expressions",
  Romance: "emotional & intimate phrasing",
};

function percentileRank(sortedAsc: number[], value: number | null | undefined): number | null {
  if (value == null || !Number.isFinite(value) || sortedAsc.length < 25) return null;
  let lo = 0;
  let hi = sortedAsc.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sortedAsc[mid] <= value) lo = mid + 1;
    else hi = mid;
  }
  return Math.max(1, Math.min(99, Math.round((lo / sortedAsc.length) * 100)));
}

async function loadCohortSamples(jitenType: number, database: Db): Promise<CohortSamples> {
  const key = `jiten-cohort:v1:${jitenType}`;
  const cached = await cacheGet<CohortSamples>(key, COHORT_TTL_MS).catch(() => undefined);
  if (cached) return cached;

  const rows = await database
    .select({
      difficultyRaw: jitenDecks.difficultyRaw,
      uniqueKanjiCount: jitenDecks.uniqueKanjiCount,
      uniqueWordCount: jitenDecks.uniqueWordCount,
      averageSentenceLength: jitenDecks.averageSentenceLength,
      dialoguePercentage: jitenDecks.dialoguePercentage,
      speechSpeed: jitenDecks.speechSpeed,
    })
    .from(jitenDecks)
    .where(and(isNull(jitenDecks.parentDeckId), eq(jitenDecks.mediaType, jitenType)));

  const numSort = (xs: number[]) => xs.sort((a, b) => a - b);
  const samples: CohortSamples = {
    difficulties: numSort(rows.map((r) => r.difficultyRaw).filter((v): v is number => v != null && v >= 0)),
    kanjis: numSort(rows.map((r) => r.uniqueKanjiCount).filter((v): v is number => v != null && v > 0)),
    uniqueWords: numSort(rows.map((r) => r.uniqueWordCount).filter((v): v is number => v != null && v > 0)),
    sentenceLengths: numSort(rows.map((r) => r.averageSentenceLength).filter((v): v is number => v != null && v > 0)),
    dialogues: numSort(rows.map((r) => r.dialoguePercentage).filter((v): v is number => v != null && v >= 0)),
    speechSpeeds: numSort(rows.map((r) => r.speechSpeed).filter((v): v is number => v != null && v > 0)),
  };

  cacheSet(key, samples).catch((err) => console.error("[linguistic] failed to cache cohort:", err));
  return samples;
}

export async function getLinguisticProfile(
  stats: JitenStats | null,
  itemType: MediaType,
  database: Db = defaultDb,
): Promise<LinguisticProfile | null> {
  if (!stats) return null;
  const seriesId = stats.parentDeckId ?? stats.deckId;

  const [mainRow, seriesRow, children] = await Promise.all([
    database.select().from(jitenDecks).where(eq(jitenDecks.deckId, stats.deckId)).limit(1).then((r) => r[0] ?? null),
    stats.parentDeckId
      ? database.select().from(jitenDecks).where(eq(jitenDecks.deckId, stats.parentDeckId)).limit(1).then((r) => r[0] ?? null)
      : Promise.resolve(null),
    database
      .select({
        deckId: jitenDecks.deckId,
        originalTitle: jitenDecks.originalTitle,
        englishTitle: jitenDecks.englishTitle,
        difficultyRaw: jitenDecks.difficultyRaw,
        characterCount: jitenDecks.characterCount,
        uniqueKanjiCount: jitenDecks.uniqueKanjiCount,
        speechSpeed: jitenDecks.speechSpeed,
      })
      .from(jitenDecks)
      .where(eq(jitenDecks.parentDeckId, seriesId))
      .orderBy(asc(jitenDecks.childOrder), asc(jitenDecks.deckId))
      .limit(60),
  ]);

  const refRow = mainRow ?? seriesRow;
  const jitenType = refRow?.mediaType ?? TYPE_TO_JITEN[itemType];
  if (!jitenType) return null;

  const cohort = await loadCohortSamples(jitenType, database);
  const difficultyRaw = stats.difficulty ?? refRow?.difficultyRaw ?? null;
  const uniqueKanji = stats.uniqueKanji ?? refRow?.uniqueKanjiCount ?? null;
  const uniqueKanjiOnce = refRow?.uniqueKanjiUsedOnceCount ?? seriesRow?.uniqueKanjiUsedOnceCount ?? null;
  const uniqueWords = stats.uniqueWords ?? refRow?.uniqueWordCount ?? null;
  const uniqueWordsOnce = refRow?.uniqueWordUsedOnceCount ?? seriesRow?.uniqueWordUsedOnceCount ?? null;
  const avgSent = refRow?.averageSentenceLength ?? seriesRow?.averageSentenceLength ?? null;
  const dialoguePct = stats.dialoguePercentage ?? refRow?.dialoguePercentage ?? null;
  const speechSpeed = SPOKEN_TYPES.has(jitenType) ? (stats.speechSpeed ?? refRow?.speechSpeed ?? null) : null;

  const axes: LinguisticAxis[] = [];
  if (uniqueKanji != null && uniqueKanji > 0) {
    const hapaxPct = uniqueKanjiOnce != null ? Math.round((uniqueKanjiOnce / uniqueKanji) * 100) : null;
    axes.push({
      key: "kanji",
      label: "Kanji load",
      valueLabel: `${uniqueKanji.toLocaleString("en-US")} unique kanji`,
      percentile: percentileRank(cohort.kanjis, uniqueKanji),
      detail: hapaxPct != null ? `${hapaxPct}% appear only once` : undefined,
    });
  }
  if (uniqueWords != null && uniqueWords > 0) {
    const hapaxPct = uniqueWordsOnce != null ? Math.round((uniqueWordsOnce / uniqueWords) * 100) : null;
    axes.push({
      key: "vocab",
      label: "Vocabulary breadth",
      valueLabel: `${uniqueWords.toLocaleString("en-US")} unique words`,
      percentile: percentileRank(cohort.uniqueWords, uniqueWords),
      detail: hapaxPct != null ? `${hapaxPct}% single-occurrence words` : undefined,
    });
  }
  if (avgSent != null && avgSent > 0) {
    axes.push({
      key: "sentence",
      label: "Sentence density",
      valueLabel: `${avgSent.toFixed(1)} chars / sentence`,
      percentile: percentileRank(cohort.sentenceLengths, avgSent),
    });
  }
  if (dialoguePct != null && dialoguePct >= 0) {
    axes.push({
      key: "dialogue",
      label: "Dialogue share",
      valueLabel: `${Math.round(dialoguePct)}% dialogue`,
      percentile: percentileRank(cohort.dialogues, dialoguePct),
      detail: dialoguePct >= 65 ? "Mostly spoken lines" : dialoguePct <= 35 ? "Prose-heavy narration" : "Balanced prose & dialogue",
    });
  }
  if (speechSpeed != null && speechSpeed > 0) {
    axes.push({
      key: "speech",
      label: "Speech pace",
      valueLabel: `${Math.round(speechSpeed)} mora/min`,
      percentile: percentileRank(cohort.speechSpeeds, speechSpeed),
      detail: speechPaceLabel(speechSpeed),
    });
  }

  const rawTags = seriesRow?.tags ?? mainRow?.tags ?? [];
  const registerClues: RegisterClue[] = rawTags
    .filter((t) => !EXCLUDED_CLUE_TAGS.has(t.name) && t.percentage >= 10)
    .sort((a, b) => b.percentage - a.percentage)
    .slice(0, 4)
    .map((t) => ({ tag: t.name, note: REGISTER_NOTES[t.name] }));

  const easierPct = difficultyRaw != null ? percentileRank(cohort.difficulties, difficultyRaw) : null;
  const slowerPct = speechSpeed != null ? percentileRank(cohort.speechSpeeds, speechSpeed) : null;

  return {
    deckId: stats.deckId,
    jitenType,
    typePlural: JITEN_TYPE_PLURAL[jitenType] ?? "titles",
    difficultyRaw,
    jlptBand: difficultyRaw != null ? jlptBandForDifficulty(difficultyRaw) : null,
    easierThan: easierPct != null ? Math.max(0, 100 - easierPct) : null,
    slowerThan: slowerPct != null ? Math.max(0, 100 - slowerPct) : null,
    axes,
    registerClues,
    subDecks: children.map((c) => ({
      deckId: c.deckId,
      title: c.englishTitle || c.originalTitle,
      difficulty: c.difficultyRaw,
      characterCount: c.characterCount,
      uniqueKanji: c.uniqueKanjiCount,
      speechSpeed: c.speechSpeed,
    })),
  };
}
