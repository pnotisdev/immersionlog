/*
 * Client-side AnkiConnect RPC helper (runs directly in the user's browser against their
 * local Anki Desktop instance at http://127.0.0.1:8765 — never sent from the server).
 */

export const DEFAULT_ANKI_URL = "http://127.0.0.1:8765";
export const ANKI_PREFS_KEY = "immersionlog:ankiconnect:v1";
const MAX_REVIEW_MS = 120_000;

export interface AnkiPrefs {
  enabled: boolean;
  url: string;
  deck: string;
  apiKey?: string;
  lastSyncedDay?: string;
  lastSyncedSeconds?: number;
}

export interface AnkiSnapshot {
  version: number;
  decks: string[];
  reviewedToday: number;
  studySecondsToday: number;
  dueCards: number;
  matureCards: number;
  recentDays: { date: string; count: number }[];
}

export function isValidAnkiUrl(raw: string): boolean {
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== "http:" && u.protocol !== "https:") return false;
    if (u.username || u.password) return false;
    if (u.hostname !== "127.0.0.1" && u.hostname !== "localhost") return false;
    return u.pathname === "/" || u.pathname === "";
  } catch {
    return false;
  }
}

export function escapeAnkiDeckQuery(deck: string): string {
  return `deck:"${deck.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

export function sumTodayReviewMs(
  reviewsByCard: Record<string, { id: number; time: number }[]>,
  startOfTodayMs: number,
): number {
  let total = 0;
  for (const entries of Object.values(reviewsByCard)) {
    if (!Array.isArray(entries)) continue;
    for (const r of entries) {
      if (typeof r?.id === "number" && r.id >= startOfTodayMs && typeof r?.time === "number" && r.time > 0) {
        total += Math.min(r.time, MAX_REVIEW_MS);
      }
    }
  }
  return total;
}

export interface AnkiInvokeOptions {
  url?: string;
  apiKey?: string;
  timeoutMs?: number;
}

export async function ankiInvoke<T>(
  action: string,
  params?: Record<string, unknown>,
  opts: AnkiInvokeOptions = {},
): Promise<T> {
  const endpoint = (opts.url || DEFAULT_ANKI_URL).trim().replace(/\/+$/, "");
  if (!isValidAnkiUrl(endpoint)) {
    throw new Error("AnkiConnect URL must be http://127.0.0.1 or http://localhost.");
  }

  const payload: Record<string, unknown> = { action, version: 6 };
  if (opts.apiKey?.trim()) payload.key = opts.apiKey.trim();
  if (params) payload.params = params;

  let res: Response;
  try {
    res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(opts.timeoutMs ?? 4000),
    });
  } catch {
    throw new Error(
      `Could not reach AnkiConnect at ${endpoint}. Make sure Anki is open, AnkiConnect (2055492159) is installed, and https://immersionlog.com is in webCorsOriginList.`,
    );
  }

  if (!res.ok) {
    throw new Error(`AnkiConnect responded with HTTP ${res.status}.`);
  }
  const json = (await res.json()) as { result?: T; error?: string | null };
  if (json.error) {
    throw new Error(`AnkiConnect: ${json.error}`);
  }
  return json.result as T;
}

export async function fetchAnkiSnapshot(opts: AnkiInvokeOptions & { deck?: string } = {}): Promise<AnkiSnapshot> {
  const version = await ankiInvoke<number>("version", undefined, opts);
  const deck = opts.deck?.trim() || "";
  const scope = deck ? `${escapeAnkiDeckQuery(deck)} ` : "";

  const [decks, globalReviewedToday, byDayRaw, dueIds, matureIds, todayCardIds] = await Promise.all([
    ankiInvoke<string[]>("deckNames", undefined, opts),
    ankiInvoke<number>("getNumCardsReviewedToday", undefined, opts).catch(() => 0),
    ankiInvoke<[string, number][]>("getNumCardsReviewedByDay", undefined, opts).catch(() => [] as [string, number][]),
    ankiInvoke<number[]>("findCards", { query: `${scope}is:due` }, opts).catch(() => [] as number[]),
    ankiInvoke<number[]>("findCards", { query: `${scope}prop:ivl>=21` }, opts).catch(() => [] as number[]),
    ankiInvoke<number[]>("findCards", { query: `${scope}rated:1` }, opts).catch(() => [] as number[]),
  ]);

  const reviewedToday = deck ? todayCardIds.length : Math.max(globalReviewedToday, todayCardIds.length);
  const now = new Date();
  const startOfTodayMs = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();

  let studyMs = 0;
  if (todayCardIds.length > 0) {
    try {
      const reviews = await ankiInvoke<Record<string, { id: number; time: number }[]>>(
        "getReviewsOfCards",
        { cards: todayCardIds.slice(0, 500) },
        opts,
      );
      studyMs = sumTodayReviewMs(reviews ?? {}, startOfTodayMs);
    } catch {
      studyMs = reviewedToday * 8_000;
    }
  }
  if (studyMs === 0 && reviewedToday > 0) {
    studyMs = reviewedToday * 8_000;
  }

  const recentDays = (Array.isArray(byDayRaw) ? byDayRaw : [])
    .slice(0, 7)
    .map(([date, count]) => ({ date: String(date), count: Number(count) || 0 }))
    .reverse();

  return {
    version,
    decks: [...decks].sort((a, b) => a.localeCompare(b)),
    reviewedToday,
    studySecondsToday: Math.round(studyMs / 1000),
    dueCards: dueIds.length,
    matureCards: matureIds.length,
    recentDays,
  };
}
