/**
 * Pure difficulty math: JLPT difficulty bands, speech pace bands, and pairwise Elo
 * calculations seeded from Jiten's 0-5 estimate. Safe on client and server.
 */

export function jitenToPriorElo(difficultyRaw: number | null | undefined): number {
  if (difficultyRaw == null || !Number.isFinite(difficultyRaw)) return 1500;
  const clamped = Math.max(0, Math.min(5, difficultyRaw));
  return Math.round((1000 + clamped * 200) * 10) / 10;
}

export function eloToScale(elo: number): number {
  const scaled = (elo - 1000) / 200;
  return Math.round(Math.max(0, Math.min(5, scaled)) * 100) / 100;
}

export function kFactor(comparisons: number): number {
  if (comparisons < 5) return 36;
  if (comparisons < 15) return 24;
  return 16;
}

/**
 * Update pairwise Elo for two items where:
 *   result = -1 => A is harder (A wins)
 *   result =  0 => about the same (draw)
 *   result =  1 => B is harder (B wins)
 */
export function updatePairwiseElo(
  eloA: number,
  eloB: number,
  result: -1 | 0 | 1,
  countA: number,
  countB: number,
): { nextA: number; nextB: number } {
  const expectedA = 1 / (1 + 10 ** ((eloB - eloA) / 400));
  const expectedB = 1 - expectedA;
  const scoreA = result === -1 ? 1 : result === 0 ? 0.5 : 0;
  const scoreB = 1 - scoreA;
  const nextA = Math.max(800, Math.min(2200, eloA + kFactor(countA) * (scoreA - expectedA)));
  const nextB = Math.max(800, Math.min(2200, eloB + kFactor(countB) * (scoreB - expectedB)));
  return {
    nextA: Math.round(nextA * 10) / 10,
    nextB: Math.round(nextB * 10) / 10,
  };
}

export function confidenceLabel(comparisons: number): "Preliminary" | "Growing" | "Consensus" {
  if (comparisons < 5) return "Preliminary";
  if (comparisons < 15) return "Growing";
  return "Consensus";
}

export interface JlptBand {
  label: string;
  jlpt: string;
  tone: "easy" | "mid" | "hard";
}

export function jlptBandForDifficulty(d: number): JlptBand {
  if (d <= 1.5) return { label: "Beginner friendly", jlpt: "~N5–N4", tone: "easy" };
  if (d <= 2.3) return { label: "Lower intermediate", jlpt: "~N4–N3", tone: "easy" };
  if (d <= 3.1) return { label: "Intermediate", jlpt: "~N3–N2", tone: "mid" };
  if (d <= 3.9) return { label: "Upper intermediate", jlpt: "~N2–N1", tone: "hard" };
  return { label: "Advanced / Native", jlpt: "~N1+", tone: "hard" };
}

export function speechPaceLabel(moraPerMin: number): "Relaxed" | "Natural" | "Fast" {
  if (moraPerMin < 300) return "Relaxed";
  if (moraPerMin <= 360) return "Natural";
  return "Fast";
}
