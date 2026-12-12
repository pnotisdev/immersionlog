import { describe, expect, it } from "vitest";
import { buildReport, chooseBucketing, type ReportSession } from "./report";

const tz = "Europe/Stockholm";

function session(iso: string, minutes: number, extra: Partial<ReportSession> = {}): ReportSession {
  return {
    startedAt: new Date(iso),
    durationSeconds: minutes * 60,
    mediaType: "anime",
    mediaItemId: null,
    title: null,
    label: null,
    coverUrl: null,
    amount: null,
    amountUnit: null,
    ...extra,
  };
}

// A Monday-to-Sunday week (2026-11-09 is a Monday), local midnight in Stockholm (UTC+1).
const from = new Date("2026-11-08T23:00:00Z");
const to = new Date("2026-11-15T23:00:00Z");
const now = new Date("2026-11-12T12:00:00Z"); // Thursday

describe("buildReport", () => {
  const sessions = [
    session("2026-11-09T18:30:00Z", 90, { mediaItemId: "a", title: "Frieren" }),
    session("2026-11-10T07:00:00Z", 30, { mediaType: "manga", mediaItemId: "b", title: "Dungeon Meshi", amount: 3, amountUnit: "chapters" }),
    session("2026-11-10T20:00:00Z", 45, { mediaItemId: "a", title: "Frieren" }),
    session("2026-11-12T09:15:00Z", 60, { mediaType: "visual_novel", label: "Some VN", amount: 12000, amountUnit: "characters" }),
  ];
  const r = buildReport({ sessions, chartFrom: from, chartTo: to, tz, now });

  it("totals", () => {
    expect(r.total).toBe((90 + 30 + 45 + 60) * 60);
    expect(r.sessions).toBe(4);
    expect(r.activeDays).toBe(3);
    // Mon..Thu have happened.
    expect(r.elapsedDays).toBe(4);
  });

  it("buckets per day with weekday labels, stacked by category", () => {
    expect(r.bucketing).toBe("day");
    expect(r.buckets.map((b) => b.label)).toEqual(["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]);
    expect(r.buckets[0].byCategory.anime).toBe(90 * 60);
    expect(r.buckets[1].byCategory).toEqual({ manga: 30 * 60, anime: 45 * 60 });
    expect(r.buckets[3].current).toBe(true);
    expect(r.buckets[4].future).toBe(true);
    expect(r.buckets[3].future).toBe(false);
  });

  it("groups titles by item, labels by text", () => {
    expect(r.titles[0]).toMatchObject({ title: "Frieren", seconds: 135 * 60, sessions: 2 });
    expect(r.titles.find((t) => t.title === "Some VN")).toBeTruthy();
  });

  it("spreads a session across the local hours it covered", () => {
    // 18:30Z = 19:30 local, 90 minutes -> 30 min in 19h, 60 min in 20h.
    expect(r.hours[19]).toBe(30 * 60);
    // 20:00Z Tuesday = 21:00 local, 45m.
    expect(r.hours[20]).toBe(60 * 60);
    expect(r.hours[21]).toBe(45 * 60);
    expect(r.hours.reduce((a, b) => a + b, 0)).toBe(r.total);
  });

  it("averages weekdays over the days that have happened", () => {
    expect(r.weekdays[0]).toBe(90 * 60);
    expect(r.weekdays[2]).toBe(0);
    expect(r.weekdays[6]).toBe(0);
  });

  it("highlights", () => {
    expect(r.longest).toMatchObject({ seconds: 90 * 60, title: "Frieren" });
    expect(r.bestDay).toEqual({ key: "2026-11-09", seconds: 90 * 60 });
    expect(r.amounts[0]).toMatchObject({ unit: "characters", amount: 12000 });
    expect(r.amounts[0].seconds).toBeGreaterThan(0);
    expect(r.charsPerHour).toBe(12000);
    expect(r.groups.listening).toBe(135 * 60);
    expect(r.groups.reading).toBe(90 * 60);
  });
});

describe("chooseBucketing", () => {
  it("picks day, week, month by span", () => {
    expect(chooseBucketing(7)).toBe("day");
    expect(chooseBucketing(62)).toBe("day");
    expect(chooseBucketing(120)).toBe("week");
    expect(chooseBucketing(800)).toBe("month");
  });
});
