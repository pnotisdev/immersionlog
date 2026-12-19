"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState, useSyncExternalStore, useTransition } from "react";
import { Check, ChevronDown, Copy, RefreshCw, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { createSession } from "@/actions/sessions";
import { useT } from "@/lib/i18n/client";
import { rich } from "@/lib/i18n/rich";
import {
  ANKI_PREFS_KEY,
  type AnkiPrefs,
  type AnkiSnapshot,
  DEFAULT_ANKI_URL,
  fetchAnkiSnapshot,
} from "@/lib/ankiconnect";
import { formatNumber } from "@/lib/format";
import { ankiErrorText } from "./anki-error";
import { Panel } from "@/components/layout/panel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

const ALL_DECKS = "__all__";

const CORS_CONFIG_SNIPPET = JSON.stringify(
  {
    apiKey: null,
    apiLogPath: null,
    ignoreOriginList: [],
    webBindAddress: "127.0.0.1",
    webBindPort: 8765,
    webCorsOriginList: ["http://localhost", "https://immersionlog.com"],
  },
  null,
  2,
);

function localDayKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function readPrefs(): AnkiPrefs {
  if (typeof window === "undefined") return { enabled: false, url: DEFAULT_ANKI_URL, deck: "" };
  try {
    const raw = localStorage.getItem(ANKI_PREFS_KEY);
    if (!raw) return { enabled: false, url: DEFAULT_ANKI_URL, deck: "" };
    const parsed = JSON.parse(raw) as Partial<AnkiPrefs>;
    return {
      enabled: Boolean(parsed.enabled),
      url: typeof parsed.url === "string" && parsed.url ? parsed.url : DEFAULT_ANKI_URL,
      deck: typeof parsed.deck === "string" ? parsed.deck : "",
      apiKey: typeof parsed.apiKey === "string" ? parsed.apiKey : undefined,
      lastSyncedDay: typeof parsed.lastSyncedDay === "string" ? parsed.lastSyncedDay : undefined,
      lastSyncedSeconds: typeof parsed.lastSyncedSeconds === "number" ? parsed.lastSyncedSeconds : undefined,
    };
  } catch {
    return { enabled: false, url: DEFAULT_ANKI_URL, deck: "" };
  }
}

function writePrefs(next: AnkiPrefs) {
  try {
    localStorage.setItem(ANKI_PREFS_KEY, JSON.stringify(next));
  } catch {
    /* ignore storage quota/private mode */
  }
}

const emptySubscribe = () => () => {};

export function AnkiConnectCard({ variant = "full" }: { variant?: "full" | "compact" }) {
  const t = useT();
  const router = useRouter();
  const hydrated = useSyncExternalStore(emptySubscribe, () => true, () => false);
  const [prefs, setPrefs] = useState<AnkiPrefs>(readPrefs);
  const [snapshot, setSnapshot] = useState<AnkiSnapshot | null>(null);
  const [loading, setLoading] = useState(() => readPrefs().enabled);
  const [error, setError] = useState<string | null>(null);
  const [showSetup, setShowSetup] = useState(false);
  const [copied, setCopied] = useState(false);
  const [logging, startLogging] = useTransition();

  const refresh = useCallback(async (cfg: AnkiPrefs, remember = true) => {
    setLoading(true);
    setError(null);
    try {
      const snap = await fetchAnkiSnapshot({ url: cfg.url, apiKey: cfg.apiKey, deck: cfg.deck });
      setSnapshot(snap);
      if (remember) {
        const next = { ...cfg, enabled: true };
        setPrefs(next);
        writePrefs(next);
      }
    } catch (err) {
      setSnapshot(null);
      setError(ankiErrorText(err, t));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    const saved = readPrefs();
    if (!saved.enabled) return;
    let cancelled = false;
    void fetchAnkiSnapshot({ url: saved.url, apiKey: saved.apiKey, deck: saved.deck })
      .then((snap) => {
        if (cancelled) return;
        setSnapshot(snap);
        setError(null);
      })
      .catch((err) => {
        if (cancelled) return;
        setSnapshot(null);
        setError(ankiErrorText(err, t));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [t]);

  function updatePref<K extends keyof AnkiPrefs>(key: K, value: AnkiPrefs[K]) {
    const next = { ...prefs, [key]: value };
    setPrefs(next);
    writePrefs(next);
    return next;
  }

  function copySnippet() {
    navigator.clipboard.writeText(CORS_CONFIG_SNIPPET).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    });
  }

  const today = localDayKey();
  const alreadySyncedSeconds = prefs.lastSyncedDay === today ? (prefs.lastSyncedSeconds ?? 0) : 0;
  const studySeconds = snapshot?.studySecondsToday ?? null;
  const unsyncedSeconds = studySeconds != null ? Math.max(0, studySeconds - alreadySyncedSeconds) : 0;
  const secondsToLog =
    studySeconds != null && studySeconds > 0
      ? unsyncedSeconds > 0
        ? Math.max(60, unsyncedSeconds)
        : Math.max(60, studySeconds)
      : 0;

  function logToday() {
    if (!snapshot || studySeconds == null || secondsToLog < 30) return;
    startLogging(async () => {
      const res = await createSession({
        mediaType: "other_reading",
        label: prefs.deck ? t("Anki ({deck})", { deck: prefs.deck }) : t("Anki reviews"),
        durationSeconds: secondsToLog,
        amount: alreadySyncedSeconds === 0 ? snapshot.reviewedToday : undefined,
        amountUnit: alreadySyncedSeconds === 0 ? "items" : undefined,
        startedAt: new Date(Date.now() - secondsToLog * 1000).toISOString(),
        notes: prefs.deck
          ? t("Synced via local AnkiConnect ({deck}: {reviewedToday} reviews today)", { deck: prefs.deck, reviewedToday: snapshot.reviewedToday })
          : t("Synced via local AnkiConnect ({reviewedToday} reviews today)", { reviewedToday: snapshot.reviewedToday }),
      });
      if (!res.ok) {
        toast.error(t(res.error));
        return;
      }
      const next: AnkiPrefs = {
        ...prefs,
        lastSyncedDay: today,
        lastSyncedSeconds: studySeconds,
      };
      setPrefs(next);
      writePrefs(next);
      toast.success(t("Logged {time} of Anki reviews", { time: t.duration(secondsToLog) }));
      router.refresh();
    });
  }

  if (!hydrated) {
    return (
      <Panel className="text-sm text-muted-foreground">
        {t("Checking local AnkiConnect preferences…")}
      </Panel>
    );
  }

  const deckItems: Record<string, string> = {
    [ALL_DECKS]: t("All decks"),
    ...Object.fromEntries((snapshot?.decks ?? []).map((d) => [d, d])),
  };

  if (variant === "compact" && !snapshot && !loading) {
    return (
      <Panel bodyClassName="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-medium">{t("Local AnkiConnect")}</p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {error ? error : t("Pull today’s card reviews, due count, mature cards, and study time straight from Anki Desktop.")}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button type="button" size="sm" variant="outline" onClick={() => void refresh(prefs)}>
            {t("Connect to Anki")}
          </Button>
          <Link href="/settings#anki" className="text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground">
            {t("Setup")}
          </Link>
        </div>
      </Panel>
    );
  }

  return (
    <Panel bodyClassName="grid gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span
            aria-hidden
            className={`size-2 rounded-full ${snapshot ? "bg-emerald-500" : error ? "bg-amber-500" : "bg-muted-foreground/40"}`}
          />
          <div>
            <p className="text-sm font-medium">
              {snapshot ? t("Connected to AnkiConnect (v{version})", { version: snapshot.version }) : t("Local AnkiConnect")}
            </p>
            <p className="text-xs text-muted-foreground">
              {t("Connects directly from your browser to Anki on this machine — your Anki data stays local until you log a session.")}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {snapshot && studySeconds != null && studySeconds >= 30 && (
            <Button type="button" size="sm" onClick={logToday} disabled={logging}>
              <Sparkles className="size-3.5" />
              {unsyncedSeconds > 0 && alreadySyncedSeconds > 0 ? t("Log +{time}", { time: t.duration(secondsToLog) }) : alreadySyncedSeconds > 0 ? t("Already logged ({time})", { time: t.duration(alreadySyncedSeconds) }) : t("Log {time} today", { time: t.duration(secondsToLog) })}
            </Button>
          )}
          <Button type="button" size="sm" variant="outline" onClick={() => void refresh(prefs)} disabled={loading}>
            <RefreshCw className={`size-3.5 ${loading ? "animate-spin" : ""}`} />
            {snapshot ? t("Refresh") : t("Test connection")}
          </Button>
        </div>
      </div>

      {variant === "full" && (
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="grid gap-1.5">
            <Label htmlFor="anki-url">{t("AnkiConnect URL")}</Label>
            <Input
              id="anki-url"
              type="url"
              value={prefs.url}
              onChange={(e) => updatePref("url", e.target.value)}
              placeholder={DEFAULT_ANKI_URL}
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="anki-deck">{t("Deck filter")}</Label>
            <Select
              items={deckItems}
              value={prefs.deck || ALL_DECKS}
              onValueChange={(v) => {
                const nextDeck = !v || v === ALL_DECKS ? "" : v;
                const next = updatePref("deck", nextDeck);
                if (snapshot) void refresh(next);
              }}
            >
              <SelectTrigger id="anki-deck" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL_DECKS}>{t("All decks")}</SelectItem>
                {(snapshot?.decks ?? []).map((d) => (
                  <SelectItem key={d} value={d}>
                    {d}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
      )}

      {error && (
        <p className="rounded-md border border-dashed px-3 py-2 text-xs text-muted-foreground">{error}</p>
      )}

      {snapshot && (
        <div className="grid gap-5">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Metric label={t("Reviewed today")} value={formatNumber(snapshot.reviewedToday)} />
            <Metric label={t("Study time today")} value={studySeconds == null ? "—" : t.duration(studySeconds)} />
            <Metric label={t("Due now")} value={formatNumber(snapshot.dueCards)} />
            <Metric label={t("Mature (21d+)")} value={formatNumber(snapshot.matureCards)} />
          </div>
          {studySeconds == null && (
            <p className="text-xs text-muted-foreground">
              {t("Anki's review times couldn't be read, so study time isn't shown or logged. Try Refresh.")}
            </p>
          )}

          {snapshot.recentDays.length > 0 && (
            <div className="grid gap-2">
              <p className="text-xs text-muted-foreground">{t("Reviews over the last {n} days", { n: snapshot.recentDays.length })}</p>
              <div className="grid grid-cols-7 gap-2">
                {(() => {
                  const max = Math.max(1, ...snapshot.recentDays.map((d) => d.count));
                  const lastIdx = snapshot.recentDays.length - 1;
                  return snapshot.recentDays.map((d, idx) => {
                    const barHeightPx = Math.max(d.count > 0 ? 6 : 2, Math.round((d.count / max) * 56));
                    const isLatest = idx === lastIdx;
                    return (
                      <div key={d.date} className="flex flex-col items-center gap-1" title={t("{date}: {count} reviews", { date: d.date, count: d.count })}>
                        <span className="text-[10px] text-muted-foreground tabular-nums">
                          {d.count > 0 ? formatNumber(d.count) : "0"}
                        </span>
                        <div className="flex h-14 w-full items-end rounded-xs bg-muted/40">
                          <div
                            className={`w-full rounded-xs transition-all ${
                              d.count === 0 ? "bg-muted-foreground/25" : isLatest ? "bg-primary" : "bg-primary/65"
                            }`}
                            style={{ height: `${barHeightPx}px` }}
                          />
                        </div>
                        <span className="text-[10px] text-dim tabular-nums">{d.date.slice(5)}</span>
                      </div>
                    );
                  });
                })()}
              </div>
            </div>
          )}
        </div>
      )}

      {(variant === "full" || error) && (
        <div className="border-t border-border pt-3">
          <button
            type="button"
            onClick={() => setShowSetup((s) => !s)}
            className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground"
          >
            <ChevronDown className={`size-3.5 transition-transform ${showSetup ? "rotate-180" : ""}`} />
            {t("Setup AnkiConnect (3 steps)")}
          </button>
          {showSetup && (
            <div className="mt-3 grid gap-2 text-xs leading-relaxed text-muted-foreground">
              <p>
                {rich(t("1. In Anki Desktop, open <b>Tools → Add-ons → Get Add-ons…</b> and enter code <c>2055492159</c>."), {
                  b: (c) => <strong>{c}</strong>,
                  c: (c) => <code className="rounded bg-muted px-1 py-0.5 text-foreground">{c}</code>,
                })}
              </p>
              <p>
                {rich(t("2. Open <b>Tools → Add-ons → AnkiConnect → Config</b>, add <c>\"https://immersionlog.com\"</c> to <c2>webCorsOriginList</c2>, then restart Anki:"), {
                  b: (c) => <strong>{c}</strong>,
                  c: (c) => <code className="rounded bg-muted px-1 py-0.5 text-foreground">{c}</code>,
                  c2: (c) => <code className="rounded bg-muted px-1 py-0.5 text-foreground">{c}</code>,
                })}
              </p>
              <div className="relative rounded-md border bg-background p-2.5 font-mono text-[11px] text-foreground">
                <pre className="overflow-x-auto">{CORS_CONFIG_SNIPPET}</pre>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="absolute top-1.5 right-1.5 h-7 px-2 text-xs"
                  onClick={copySnippet}
                >
                  {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
                  {copied ? t("Copied") : t("Copy")}
                </Button>
              </div>
              <p>
                {rich(
                  t("3. In Chrome, choose <b>Allow</b> when this site asks to access apps on your device. If you blocked it, click the icon left of the address bar, open <b>Site settings</b> and set <b>Local network access</b> to Allow."),
                  { b: (c) => <strong>{c}</strong> },
                )}
              </p>
            </div>
          )}
        </div>
      )}
    </Panel>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  const t = useT();
  return (
    <div className="rounded-md border border-border bg-background/60 px-3 py-2">
      <p className="text-xs text-muted-foreground">{t(label)}</p>
      <p className="mt-0.5 text-base font-semibold tabular-nums">{value}</p>
    </div>
  );
}
