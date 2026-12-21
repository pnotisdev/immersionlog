import { describe, expect, it } from "vitest";
import { MEDIA_TYPES, UNITS } from "@/db/schema";
import { parseDurationInput, formatDurationInput } from "@/lib/duration-parse";
import { MEDIA_TYPE_META, STATUS_LABELS, UNIT_LABELS } from "@/lib/media";
import { LIBRARY_SORT_LABELS } from "@/lib/library-sort";
import { formatKeyRange } from "@/lib/range-params";
import { createTranslator, localeOf } from "./index";
import { ja } from "./ja";
import { phrasesInSource } from "./phrases";

const en = createTranslator("en");
const t = createTranslator("ja", ja);

describe("Japanese phrases", () => {
  it("cover every t(\"…\") in the source", () => {
    const missing = [...phrasesInSource()].filter(([text]) => !(text in ja));
    expect(missing).toEqual([]);
  });

  it("cover the labels that are translated where they render", () => {
    const labels = [
      ...MEDIA_TYPES.map((m) => MEDIA_TYPE_META[m].label).filter((l) => l !== "YouTube"),
      ...UNITS.map((u) => UNIT_LABELS[u]),
      ...Object.values(STATUS_LABELS),
      ...Object.values(LIBRARY_SORT_LABELS),
    ];
    expect(labels.filter((l) => !(l in ja))).toEqual([]);
  });

  it("keep every placeholder and tag of the English", () => {
    // Japanese leaves out what its grammar doesn't need: the English verb of "what you {verb}".
    const optional = new Set(["{verb}"]);
    const marks = (s: string) => [...new Set(s.match(/\{\w+\}|<\/?\w+>/g) ?? [])].filter((m) => !optional.has(m)).sort();
    const broken = Object.entries(ja).filter(([key, value]) => String(marks(key)) !== String(marks(value)));
    expect(broken).toEqual([]);
  });
});

describe("patterns", () => {
  it("translate finished sentences from the server, values included", () => {
    expect(t("Images must be under 2MB")).toBe("画像は2MBまでです");
    expect(t("selected Love in the Air in VN Club")).toBe("さんが「VN Club」の課題作品を「Love in the Air」に決めました");
    expect(t("You've already logged 23h on Dec 16, 2026; a day only has 24 hours (1h left).")).toBe("2026年12月16日にはすでに23時間記録しています。1日は24時間までです（残り1時間）。");
    expect(t("You've already logged 23h 30m on Sep 3, 2026; a day only has 24 hours.")).toBe("2026年9月3日にはすでに23時間30分記録しています。1日は24時間までです。");
    expect(t("7h 52m / 10h")).toBe("7時間52分 / 10時間");
    expect(t("258.6K chars")).toBe("25.9万文字");
    expect(en("Images must be under 2MB")).toBe("Images must be under 2MB");
  });
  it("leave names and titles alone", () => {
    expect(t("ゆるキャン△")).toBe("ゆるキャン△");
  });
});

describe("createTranslator", () => {
  it("leaves English as written, minus the context", () => {
    expect(en("timer::Paused")).toBe("Paused");
    expect(en("{n} day|{n} days", { n: 1 })).toBe("1 day");
    expect(en("{n} day|{n} days", { n: 1200 })).toBe("1,200 days");
    expect(en.amount(1, "episodes")).toBe("1 episode");
    expect(en.day("2026-12-16")).toBe("Wed, Dec 16");
  });

  it("uses Japanese counters, dates and durations", () => {
    expect(t("timer::Paused")).toBe("一時停止中");
    expect(t("{n} day|{n} days", { n: 12 })).toBe("12日");
    expect(t.amount(12, "episodes")).toBe("12話");
    expect(t.duration(5400)).toBe("1時間30分");
    expect(t.duration(0)).toBe("—");
    expect(t.compact(1_234_567)).toBe("123.5万");
    expect(t.day("2026-12-16")).toBe("12月16日(水)");
    expect(formatKeyRange("2026-12-07", "2026-12-13", "2026-12-16", "ja")).toBe("12月7日～13日");
    expect(formatKeyRange("2026-11-30", "2026-12-06", "2026-12-16", "ja")).toBe("11月30日～12月6日");
  });

  it("falls back to the English for a phrase it doesn't have", () => {
    expect(t("Something brand new {x}", { x: "a" })).toBe("Something brand new a");
  });

  it("treats anything but ja as English", () => {
    expect([localeOf(null), localeOf({ language: "fr" }), localeOf({ language: "ja" })]).toEqual(["en", "en", "ja"]);
  });
});

describe("progress", () => {
  const p = { progress: 12, progressUnit: "episodes", totalAmount: 24, totalUnit: "episodes" } as const;

  it("reads as a count in either language", () => {
    expect(en.progress(p)).toBe("12 / 24 episodes");
    expect(t.progress(p)).toBe("12 / 24話");
    expect(en.progress({ ...p, progress: 1, totalAmount: null })).toBe("1 episode");
  });

  it("leaves out a total counted in something else", () => {
    expect(en.progress({ ...p, totalUnit: "volumes" })).toBe("12 episodes");
  });

  it("is null when there is nothing to count", () => {
    expect(en.progress({ ...p, progress: 0, totalAmount: null })).toBeNull();
    expect(en.progress({ ...p, progressUnit: null })).toBeNull();
  });

  it("translates hours written with a thousands separator", () => {
    const ja = createTranslator("ja", { "~::Longest {time}": "最長 {time}" });
    expect(ja("Longest 1,234h 5m")).toBe("最長 1,234時間5分");
  });
});

describe("durations typed in Japanese", () => {
  it.each([["45分", 2700], ["1時間30分", 5400], ["1時間半", 5400], ["２時間", 7200], ["１：３０", 5400], ["1h 30m", 5400]])("%s", (text, seconds) => {
    expect(parseDurationInput(text)).toBe(seconds);
  });
  it("round-trips the box's own format", () => {
    for (const s of [900, 3600, 5400]) expect(parseDurationInput(formatDurationInput(s, "ja"))).toBe(s);
  });
});
