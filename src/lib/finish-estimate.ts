import { dayKey } from "@/lib/dates";

type EstimateSession = { startedAt: Date; durationSeconds: number; amount: number | null; amountUnit: string | null };

export type FinishEstimate = {
  /** Seconds still to go at the member's own pace on this title. */
  secondsLeft: number;
  /** Day key the title would be finished on at the last two weeks' rate, when there was one. */
  finishKey: string | null;
};

const RECENT_DAYS = 14;

/**
 * How much time a title has left, from the member's own pace on it: seconds per unit from the
 * sessions that logged an amount in the progress unit, or else all time over the progress so far.
 * The finish day spreads that over the time they gave the title in the last two weeks.
 */
export function finishEstimate(input: {
  sessions: EstimateSession[];
  progress: number | null;
  progressUnit: string | null;
  totalAmount: number | null;
  totalUnit: string | null;
  now: Date;
  tz: string;
}): FinishEstimate | null {
  const { sessions, progress, progressUnit, totalAmount, totalUnit, now, tz } = input;
  if (!progressUnit || !totalAmount || totalUnit !== progressUnit || !progress || progress <= 0 || progress >= totalAmount) return null;

  let pacedSeconds = 0;
  let pacedAmount = 0;
  for (const s of sessions) {
    if (s.amountUnit === progressUnit && s.amount && s.amount > 0) {
      pacedSeconds += s.durationSeconds;
      pacedAmount += s.amount;
    }
  }
  const allSeconds = sessions.reduce((a, s) => a + s.durationSeconds, 0);
  // A pace from a few minutes of logging says little; wait for half an hour of it.
  const perUnit = pacedSeconds >= 1800 && pacedAmount > 0 ? pacedSeconds / pacedAmount : allSeconds >= 1800 ? allSeconds / progress : null;
  if (perUnit == null) return null;

  const secondsLeft = Math.round(perUnit * (totalAmount - progress));
  const since = now.getTime() - RECENT_DAYS * 86_400_000;
  const recent = sessions.reduce((a, s) => (s.startedAt.getTime() >= since ? a + s.durationSeconds : a), 0);
  let finishKey: string | null = null;
  if (recent > 0) {
    const days = Math.ceil(secondsLeft / (recent / RECENT_DAYS));
    // Past a year the date is a guess dressed up as a fact.
    if (days <= 365) finishKey = dayKey(new Date(now.getTime() + days * 86_400_000), tz);
  }
  return { secondsLeft, finishKey };
}
