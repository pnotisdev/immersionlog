import "server-only";
import { addDays } from "date-fns";
import type { MediaType, Unit } from "@/db/schema";
import { dayStart, eachDayKey, presetRange } from "@/lib/dates";
import { buildReport, type Report, type ReportSession } from "@/lib/report";
import { getShelves, type ShelfKey } from "@/lib/sources/browse";
import type { SearchResult } from "@/lib/sources/types";
import type { HeatmapDay } from "@/components/stats/heatmap";

/**
 * Sample data for the landing page's product previews. The cover art and titles are
 * real (the same public AniList/VNDB shelves Discover uses); every number — sessions,
 * hours, streaks — is fabricated, deterministically, so server and client render the
 * same thing and the page doesn't reshuffle on every visit.
 */

/** Cheap deterministic noise in [0, 1). */
function noise(seed: number): number {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

export async function getPreviewShelves() {
  return getShelves(["anime", "manga", "light_novel", "visual_novel"] as const satisfies readonly ShelfKey[]);
}

export function pickPool(shelves: Awaited<ReturnType<typeof getPreviewShelves>>): SearchResult[] {
  return shelves.flatMap((s) => s.items).filter((i) => i.coverUrl);
}

/** One of each medium where the pool has it, so a preview shows the range of the app. */
function cast(pool: SearchResult[]) {
  const of = (t: MediaType, n = 0) => pool.filter((i) => i.mediaType === t)[n] ?? pool[n % Math.max(1, pool.length)];
  return { anime: of("anime"), anime2: of("anime", 1), manga: of("manga"), vn: of("visual_novel"), ln: of("light_novel") };
}

export interface DemoEntry {
  id: string;
  title: string;
  mediaType: MediaType;
  coverUrl: string | null;
  /** "19:30 – 20:15" */
  range: string;
  seconds: number;
  amount: string | null;
}

export interface DemoDay {
  label: string;
  seconds: number;
  entries: DemoEntry[];
}

const UNIT_FOR: Partial<Record<MediaType, Unit>> = { anime: "episodes", manga: "chapters", light_novel: "pages", visual_novel: "characters" };

/** The fixed cast of a fortnight: what was watched/read/heard, roughly when, and for how long. */
function fortnight(pool: SearchResult[]): ReportSession[] {
  const c = cast(pool);
  const item = (r: SearchResult | undefined, fallback: MediaType) => ({
    mediaType: (r?.mediaType ?? fallback) as MediaType,
    mediaItemId: r ? `${r.source}-${r.sourceId}` : null,
    title: r?.title ?? null,
    label: null,
    coverUrl: r?.coverUrl ?? null,
  });
  const label = (text: string, mediaType: MediaType) => ({ mediaType, mediaItemId: null, title: null, label: text, coverUrl: null });
  const habits = [
    { what: item(c.anime, "anime"), hour: 20, minutes: 48, chance: 0.75, amount: 2 },
    { what: item(c.vn, "visual_novel"), hour: 22, minutes: 75, chance: 0.55, amount: 18000 },
    { what: item(c.manga, "manga"), hour: 13, minutes: 32, chance: 0.5, amount: 6 },
    { what: label("Nihongo con Teppei", "podcast"), hour: 8, minutes: 22, chance: 0.65, amount: 0 },
    { what: item(c.ln, "light_novel"), hour: 17, minutes: 40, chance: 0.35, amount: 24 },
    { what: label("NHK News Web Easy", "news"), hour: 7, minutes: 15, chance: 0.4, amount: 0 },
    { what: item(c.anime2, "anime"), hour: 19, minutes: 24, chance: 0.3, amount: 1 },
  ];
  const today = presetRange("today", "UTC").from;
  const out: ReportSession[] = [];
  for (let d = 13; d >= 0; d--) {
    const day = addDays(today, -d);
    habits.forEach((h, i) => {
      const r = noise(d * 7 + i);
      if (r > h.chance) return;
      // Today only has what's already happened by the evening timer.
      if (d === 0 && h.hour > 18) return;
      const minutes = Math.round(h.minutes * (0.6 + noise(d * 13 + i) * 0.9));
      const unit = UNIT_FOR[h.what.mediaType] ?? null;
      out.push({
        ...h.what,
        startedAt: new Date(day.getTime() + (h.hour * 60 + Math.round(noise(d + i * 3) * 40)) * 60_000),
        durationSeconds: minutes * 60,
        amount: unit && h.amount ? Math.max(1, Math.round(h.amount * (minutes / h.minutes))) : null,
        amountUnit: unit && h.amount ? unit : null,
      });
    });
  }
  return out.sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime());
}

const hm = (d: Date) => `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;

function toEntry(s: ReportSession, i: number): DemoEntry {
  const end = new Date(s.startedAt.getTime() + s.durationSeconds * 1000);
  const unit = s.amountUnit;
  return {
    id: `demo-${i}`,
    title: s.title ?? s.label ?? "",
    mediaType: s.mediaType,
    coverUrl: s.coverUrl,
    range: `${hm(s.startedAt)} – ${hm(end)}`,
    seconds: s.durationSeconds,
    amount:
      s.amount && unit
        ? `${s.amount >= 1000 ? `${(s.amount / 1000).toFixed(1)}k` : s.amount} ${s.amount === 1 ? unit.replace(/s$/, "") : unit}`
        : null,
  };
}

export interface LandingDemo {
  /** The running timer in the hero. */
  timer: { title: string; mediaType: MediaType; coverUrl: string | null; startedAt: string };
  days: DemoDay[];
  week: { key: string; seconds: number; current: boolean; future: boolean }[];
  report: Report;
  /** Last-14-days sessions as calendar blocks for the week view (Mon–Sun of this week). */
  calendar: { day: number; start: number; end: number; title: string; mediaType: MediaType }[];
  calendarDays: string[];
}

export function buildLandingDemo(pool: SearchResult[], now = new Date()): LandingDemo {
  const sessions = fortnight(pool);
  const c = cast(pool);
  const todayKey = presetRange("today", "UTC", now).from.toISOString().slice(0, 10);

  // Today and yesterday, as the entry list groups them.
  const byDay = new Map<string, ReportSession[]>();
  for (const s of sessions) {
    const k = s.startedAt.toISOString().slice(0, 10);
    byDay.set(k, [...(byDay.get(k) ?? []), s]);
  }
  const keys = [...byDay.keys()].sort().reverse().slice(0, 2);
  const yesterdayKey = addDays(new Date(`${todayKey}T00:00:00Z`), -1).toISOString().slice(0, 10);
  const dayName = new Intl.DateTimeFormat("en", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" });
  let n = 0;
  const days = keys.map((k) => {
    const list = byDay.get(k)!;
    return {
      label: k === todayKey ? "Today" : k === yesterdayKey ? "Yesterday" : dayName.format(new Date(`${k}T00:00:00Z`)),
      seconds: list.reduce((a, s) => a + s.durationSeconds, 0),
      entries: list.map((s) => toEntry(s, n++)),
    };
  });

  // This week, Monday first.
  const monday = new Date(`${todayKey}T00:00:00Z`);
  monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
  const weekKeys = eachDayKey(monday, addDays(monday, 7), "UTC");
  const week = weekKeys.map((k) => ({
    key: k,
    seconds: (byDay.get(k) ?? []).reduce((a, s) => a + s.durationSeconds, 0),
    current: k === todayKey,
    future: k > todayKey,
  }));

  const report = buildReport({
    sessions,
    chartFrom: dayStart(eachDayKey(addDays(now, -13), addDays(now, 1), "UTC")[0], "UTC"),
    chartTo: addDays(presetRange("today", "UTC", now).from, 1),
    tz: "UTC",
    now,
  });

  const calendar = sessions
    .map((s) => {
      const k = s.startedAt.toISOString().slice(0, 10);
      const day = weekKeys.indexOf(k);
      const start = s.startedAt.getUTCHours() * 60 + s.startedAt.getUTCMinutes();
      return { day, start, end: Math.min(1440, start + s.durationSeconds / 60), title: s.title ?? s.label ?? "", mediaType: s.mediaType };
    })
    .filter((b) => b.day >= 0);

  return {
    timer: {
      title: c.anime?.title ?? "Frieren: Beyond Journey's End",
      mediaType: "anime",
      coverUrl: c.anime?.coverUrl ?? null,
      startedAt: new Date(now.getTime() - (38 * 60 + 12) * 1000).toISOString(),
    },
    days,
    week,
    report,
    calendar,
    calendarDays: weekKeys,
  };
}

/** A shelf of real covers with fabricated progress, for the library section. */
export function buildShelf(pool: SearchResult[], count: number) {
  return pool.slice(0, count).map((item, i) => {
    const total = item.totalAmount ?? (item.mediaType === "anime" ? 24 : 180);
    const done = i % 4 === 2;
    const progress = done ? total : Math.round(total * (0.15 + noise(i) * 0.7));
    const unit = item.totalUnit ?? UNIT_FOR[item.mediaType] ?? "episodes";
    return { key: `${item.source}-${item.sourceId}`, title: item.title, coverUrl: item.coverUrl, mediaType: item.mediaType, progress, total, unit, done };
  });
}

/** A year of fabricated activity for the heatmap: sparse a year ago, a habit by now. */
export function buildHeatmapDays(): HeatmapDay[] {
  const range = presetRange("365d", "UTC");
  const keys = eachDayKey(range.from, range.to, "UTC");
  const n = keys.length;
  return keys.map((key, i) => {
    const idx = n - 1 - i; // days ago, 0 = today
    const dow = new Date(key + "T00:00:00Z").getUTCDay();
    const weekendDip = dow === 0 || dow === 6 ? 0.75 : 1;
    let seconds = 0;
    if (idx <= 52) {
      seconds = noise(i) > 0.08 ? Math.round((2200 + noise(i + 1) * 6200) * weekendDip) : 0;
    } else if (idx <= 150) {
      seconds = noise(i) > 0.4 ? Math.round((1100 + noise(i + 2) * 4200) * weekendDip) : 0;
    } else {
      seconds = noise(i) > 0.6 ? Math.round((800 + noise(i + 3) * 3000) * weekendDip) : 0;
    }
    return { key, seconds, sessions: seconds > 0 ? 1 + Math.round(noise(i + 4) * 2) : 0 };
  });
}
