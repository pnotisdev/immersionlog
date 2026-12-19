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
  /** null when Anki's review times couldn't be read: nothing should be logged from a guess. */
  studySecondsToday: number | null;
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

/**
 * Why a request to AnkiConnect failed. The settings card turns each code into
 * instructions; the message is the English fallback.
 * - unreachable: nothing answered (Anki closed, wrong port, or origin not in webCorsOriginList)
 * - timeout: a connection that never answered
 * - permission / blocked: the browser is waiting for, or has refused, local network access
 */
export type AnkiErrorCode = "invalid-url" | "unreachable" | "timeout" | "permission" | "blocked" | "http" | "anki";

export class AnkiConnectError extends Error {
  constructor(
    readonly code: AnkiErrorCode,
    readonly endpoint: string,
    message: string,
  ) {
    super(message);
    this.name = "AnkiConnectError";
  }
}

/**
 * Chrome asks before a website may reach apps on this computer ("Local network
 * access"). Newer versions call the permission loopback-network, older ones
 * local-network-access; other browsers don't know either and get null.
 */
export async function localNetworkPermission(): Promise<PermissionState | null> {
  if (typeof navigator === "undefined" || !navigator.permissions?.query) return null;
  for (const name of ["loopback-network", "local-network-access"]) {
    try {
      return (await navigator.permissions.query({ name: name as PermissionName })).state;
    } catch {
      /* not a permission this browser knows */
    }
  }
  return null;
}

function ankiEndpoint(opts: AnkiInvokeOptions) {
  const endpoint = (opts.url || DEFAULT_ANKI_URL).trim().replace(/\/+$/, "");
  if (!isValidAnkiUrl(endpoint)) {
    throw new AnkiConnectError("invalid-url", endpoint, "AnkiConnect URL must be http://127.0.0.1 or http://localhost.");
  }
  return endpoint;
}

async function ankiPost<T>(endpoint: string, payload: Record<string, unknown>, opts: AnkiInvokeOptions): Promise<T> {
  const permission = await localNetworkPermission();
  if (permission === "denied") {
    throw new AnkiConnectError("blocked", endpoint, "The browser is blocking this site from reaching apps on this computer.");
  }
  let res: Response;
  try {
    res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      // While Chrome's permission prompt is open the request waits for an answer,
      // so give the user time to click Allow instead of failing after 4 seconds.
      signal: AbortSignal.timeout(permission === "prompt" ? 60_000 : (opts.timeoutMs ?? 4000)),
    });
  } catch (err) {
    if ((await localNetworkPermission()) === "prompt") {
      throw new AnkiConnectError("permission", endpoint, "The browser needs permission for this site to reach apps on this computer.");
    }
    const timedOut = err instanceof DOMException && err.name === "TimeoutError";
    throw new AnkiConnectError(
      timedOut ? "timeout" : "unreachable",
      endpoint,
      `Could not reach AnkiConnect at ${endpoint}. Make sure Anki is open, AnkiConnect (2055492159) is installed, the port matches webBindPort, and https://immersionlog.com is in webCorsOriginList.`,
    );
  }

  if (!res.ok) {
    throw new AnkiConnectError("http", endpoint, `AnkiConnect responded with HTTP ${res.status}.`);
  }
  const json = (await res.json()) as { result?: T; error?: string | null };
  if (json.error) {
    throw new AnkiConnectError("anki", endpoint, `AnkiConnect: ${json.error}`);
  }
  return json.result as T;
}

function ankiPayload(action: string, params: Record<string, unknown> | undefined, opts: AnkiInvokeOptions) {
  const payload: Record<string, unknown> = { action, version: 6 };
  if (opts.apiKey?.trim()) payload.key = opts.apiKey.trim();
  if (params) payload.params = params;
  return payload;
}

export async function ankiInvoke<T>(
  action: string,
  params?: Record<string, unknown>,
  opts: AnkiInvokeOptions = {},
): Promise<T> {
  return ankiPost<T>(ankiEndpoint(opts), ankiPayload(action, params, opts), opts);
}

export type AnkiResult = { ok: true; value: unknown } | { ok: false; error: string };

/**
 * Several actions in one request. AnkiConnect serves one connection at a time with
 * a small backlog, and a burst of parallel requests from the browser can lose one
 * ("Failed to fetch") — which is how study time once fell back to a guess.
 */
export async function ankiMulti(
  actions: { action: string; params?: Record<string, unknown> }[],
  opts: AnkiInvokeOptions = {},
): Promise<AnkiResult[]> {
  const endpoint = ankiEndpoint(opts);
  const replies = await ankiPost<unknown[]>(
    endpoint,
    ankiPayload("multi", { actions: actions.map((a) => ankiPayload(a.action, a.params, opts)) }, opts),
    opts,
  );
  return actions.map((_, i) => {
    const reply = Array.isArray(replies) ? replies[i] : undefined;
    if (reply && typeof reply === "object" && "result" in reply && "error" in reply) {
      const { result, error } = reply as { result: unknown; error: string | null };
      return error ? { ok: false, error: String(error) } : { ok: true, value: result };
    }
    return reply === undefined ? { ok: false, error: "No reply" } : { ok: true, value: reply };
  });
}

/** Card ids as numbers: this AnkiConnect returns empty review lists for ids sent as text. */
function cardIds(r: AnkiResult): number[] | null {
  if (!r.ok || !Array.isArray(r.value)) return null;
  return r.value.map(Number).filter(Number.isFinite);
}

/** Today's study time from Anki's own answer times, or null when they can't be read. */
async function studySecondsSince(cards: number[], startOfTodayMs: number, opts: AnkiInvokeOptions): Promise<number | null> {
  if (!cards.length) return 0;
  let ms = 0;
  let found = false;
  try {
    for (let i = 0; i < cards.length; i += 500) {
      const reviews = await ankiInvoke<Record<string, { id: number; time: number }[]>>(
        "getReviewsOfCards",
        { cards: cards.slice(i, i + 500) },
        opts,
      );
      ms += sumTodayReviewMs(reviews ?? {}, startOfTodayMs);
      found ||= Object.values(reviews ?? {}).some((list) => Array.isArray(list) && list.some((r) => r?.id >= startOfTodayMs));
    }
  } catch {
    return null;
  }
  // Cards were reviewed today, so an answer without any of today's reviews was not read properly.
  return found ? Math.round(ms / 1000) : null;
}

export async function fetchAnkiSnapshot(opts: AnkiInvokeOptions & { deck?: string } = {}): Promise<AnkiSnapshot> {
  const version = await ankiInvoke<number>("version", undefined, opts);
  const deck = opts.deck?.trim() || "";
  const scope = deck ? `${escapeAnkiDeckQuery(deck)} ` : "";

  const [decksR, reviewedR, byDayR, dueR, matureR, todayR] = await ankiMulti(
    [
      { action: "deckNames" },
      { action: "getNumCardsReviewedToday" },
      { action: "getNumCardsReviewedByDay" },
      { action: "findCards", params: { query: `${scope}is:due` } },
      // Suspended cards aren't being studied, so they don't count as known.
      { action: "findCards", params: { query: `${scope}prop:ivl>=21 -is:suspended` } },
      { action: "findCards", params: { query: `${scope}rated:1` } },
    ],
    opts,
  );
  if (!decksR.ok) throw new AnkiConnectError("anki", ankiEndpoint(opts), `AnkiConnect: ${decksR.error}`);
  const decks = Array.isArray(decksR.value) ? decksR.value.map(String) : [];
  const globalReviewedToday = reviewedR.ok ? Number(reviewedR.value) || 0 : 0;
  const todayCardIds = cardIds(todayR);

  const reviewedToday = deck ? (todayCardIds?.length ?? 0) : Math.max(globalReviewedToday, todayCardIds?.length ?? 0);
  const now = new Date();
  const startOfTodayMs = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const studySecondsToday = todayCardIds ? await studySecondsSince(todayCardIds, startOfTodayMs, opts) : null;

  const byDayRaw = byDayR.ok && Array.isArray(byDayR.value) ? (byDayR.value as [string, number][]) : [];
  const recentDays = byDayRaw
    .slice(0, 7)
    .map(([date, count]) => ({ date: String(date), count: Number(count) || 0 }))
    .reverse();

  return {
    version,
    decks: decks.sort((a, b) => a.localeCompare(b)),
    reviewedToday,
    studySecondsToday,
    dueCards: cardIds(dueR)?.length ?? 0,
    matureCards: cardIds(matureR)?.length ?? 0,
    recentDays,
  };
}
