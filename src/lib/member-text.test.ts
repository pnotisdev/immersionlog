import { describe, expect, it } from "vitest";
import { isAvatarUrl } from "./avatar";
import { toCsv } from "./csv";
import { parseSessionsCsv } from "./csv-import";
import { newFollowerEmail, verificationEmail } from "./emails";
import { cleanName, NAME_MAX } from "./username";
import { youtubeChannelUrl } from "./youtube-link";

/** What members type or link to, before other people see it. */

describe("cleanName", () => {
  it("keeps ordinary names", () => {
    for (const name of ["Mika", "山田 太郎", "Jean-Luc O'Neill", "🌸 Hana"]) expect(cleanName(name)).toBe(name);
  });
  it("makes one short line, without control or text-direction characters", () => {
    expect(cleanName("  a\n\tb\u202egnp.exe\u0000 ")).toBe("a b gnp.exe");
    expect(cleanName("x".repeat(300_000))).toHaveLength(NAME_MAX);
    expect([...cleanName("𠮷".repeat(200))]).toHaveLength(NAME_MAX);
    expect(cleanName(" \n ")).toBe("");
    expect(cleanName({})).toBe("");
  });
});

it("shows only pictures from here, Google sign-ups and the demo accounts", () => {
  for (const url of ["/api/avatar/abc_1-2?v=1766000000000", "https://lh3.googleusercontent.com/a/x=s96-c", "https://api.dicebear.com/9.x/a/svg"]) expect(isAvatarUrl(url), url).toBe(true);
  for (const url of ["https://evil.example/pixel.gif", "/api/avatar/../../x", "//evil.example/a", "https://lh3.googleusercontent.com.evil.example/a", "http://lh3.googleusercontent.com/a", "data:image/png;base64,AA", "", null, 5]) {
    expect(isAvatarUrl(url), String(url)).toBe(false);
  }
});

it("links channels only to YouTube channel pages", () => {
  expect(youtubeChannelUrl("http://m.youtube.com/@Nihongo?x=1#y")).toBe("https://www.youtube.com/@Nihongo");
  expect(youtubeChannelUrl("https://www.youtube.com/channel/UCVx6RFaEAg46xfAsD2zz16w")).toBe("https://www.youtube.com/channel/UCVx6RFaEAg46xfAsD2zz16w");
  for (const link of ["https://evil.example/@a", "https://www.youtube.com.evil.example/@a", "https://www.youtube.com/redirect?q=https://evil.example", "javascript:alert(1)", "https://www.youtube.com@evil.example/@a", "", null]) {
    expect(youtubeChannelUrl(link), String(link)).toBeNull();
  }
});

describe("emails", () => {
  it("greets by first name", () => {
    expect(verificationEmail("Mika Tanaka", "https://immersionlog.com/v").text).toContain("Hi Mika,");
  });
  it("never carries a link someone typed as their name", () => {
    for (const name of ["https://evil.example", "evil.example/win", "www.evil.example", "a@evil.example"]) {
      const { subject, text, html } = verificationEmail(name, "https://immersionlog.com/v");
      expect(subject + text + html, name).not.toContain("evil");
      const mail = newFollowerEmail("Mika", name, null, "https://immersionlog.com/unsubscribe");
      expect(mail.subject + mail.text + mail.html, name).not.toContain("evil");
    }
  });
});

describe("CSV exports", () => {
  const cells = ["=HYPERLINK(\"https://evil.example\")", "+1", "-1", "@SUM(A1)", "\t=1", "＝1", "'quoted", "'=1", "Steins;Gate", "a, \"b\"\nc"];
  it("mark text that a spreadsheet would run", () => {
    const [, ...lines] = toCsv([{ a: "=1+1" }, { a: "＋1" }, { a: "ok" }, { a: "'ok" }, { a: "'=1" }], ["a"]).split(/\r?\n/);
    expect(lines.filter(Boolean)).toEqual(["'=1+1", "'＋1", "ok", "'ok", "''=1"]);
    expect(toCsv([{ a: -5 }], ["a"])).toContain("-5");
  });
  it("import again as they were", () => {
    const rows = cells.map((text) => ({ date: "2026-11-01T10:00:00.000Z", media_type: "anime", title: text, duration_seconds: 1440, amount: "", amount_unit: "", notes: text }));
    const back = parseSessionsCsv(toCsv(rows, ["date", "media_type", "title", "duration_seconds", "amount", "amount_unit", "notes"]), "UTC", Date.parse("2026-12-10T12:00:00Z"));
    expect(back.rows.map((r) => r.notes)).toEqual(cells);
    expect(back.rows.map((r) => r.label)).toEqual(cells);
  });
});
