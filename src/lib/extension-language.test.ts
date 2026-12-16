/**
 * Runs the browser extension's real scripts (extension/*.js) against a stand-in YouTube page
 * and extension API: only Japanese videos may be posted, the rest wait in the popup.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";
import { describe, expect, it } from "vitest";

const script = (name: string) => readFileSync(join(process.cwd(), "extension", name), "utf8");
const settle = () => new Promise((r) => setTimeout(r, 20));

interface Track {
  languageCode: string;
  kind?: string;
}
interface Verdict {
  classifyYouTube(v: { tracks: Track[] | null; title?: string | null; channel?: string | null }): string;
  youTubeVideoId(href: string): string | null;
}

const { classifyYouTube, youTubeVideoId } = (() => {
  const ctx = vm.createContext({ URL }) as vm.Context & { immersionlogLanguage: Verdict };
  vm.runInContext(script("language.js"), ctx);
  return ctx.immersionlogLanguage;
})();

const asr = (languageCode: string): Track => ({ languageCode, kind: "asr" });
const uploaded = (languageCode: string): Track => ({ languageCode });

describe("classifyYouTube", () => {
  it("goes by the spoken language when YouTube knows it", () => {
    expect(classifyYouTube({ tracks: [asr("ja")], title: "Let's Go Find Spring" })).toBe("japanese");
    expect(classifyYouTube({ tracks: [asr("en"), uploaded("ja")], title: "This Phone Mod HAS A VIRUS" })).toBe("other");
    expect(classifyYouTube({ tracks: [asr("en")], title: "日本に行ってみた" })).toBe("other");
  });

  it("doesn't take a Japanese translation as proof", () => {
    expect(classifyYouTube({ tracks: [uploaded("en"), uploaded("ja")], title: "Chess tips" })).toBe("unclear");
    expect(classifyYouTube({ tracks: [uploaded("en"), uploaded("ja")], title: "Easy Japanese Listening" })).toBe("japanese");
    expect(classifyYouTube({ tracks: [uploaded("ja")], title: "Morning walk" })).toBe("japanese");
  });

  it("falls back to the title and channel", () => {
    expect(classifyYouTube({ tracks: [], title: "無人島 Wi-Fi / nasca feat. 重音テト" })).toBe("japanese");
    expect(classifyYouTube({ tracks: null, title: "Vlog #3", channel: "ゆる言語学ラジオ" })).toBe("japanese");
    expect(classifyYouTube({ tracks: [], title: "My BEST Chess move of ALL TIME!", channel: "Chess" })).toBe("unclear");
    expect(classifyYouTube({ tracks: null })).toBe("unclear");
  });
});

it("reads the video id from watch, Shorts and live addresses", () => {
  expect(youTubeVideoId("https://www.youtube.com/watch?v=aaaaaaaaaaa&t=3")).toBe("aaaaaaaaaaa");
  expect(youTubeVideoId("https://www.youtube.com/shorts/bbbbbbbbbbb?feature=share")).toBe("bbbbbbbbbbb");
  expect(youTubeVideoId("https://www.youtube.com/live/ccccccccccc")).toBe("ccccccccccc");
  expect(youTubeVideoId("https://www.youtube.com/feed/subscriptions")).toBeNull();
});

const playerHtml = (id: string, title: string, tracks: Track[]) =>
  `var ytInitialPlayerResponse = ${JSON.stringify({
    ...(tracks.length
      ? { captions: { captionTracks: tracks.map((t) => ({ ...t, baseUrl: `https://www.youtube.com/api/timedtext?v=${id}` })) } }
      : {}),
    videoDetails: { videoId: id, title, author: "Some [Channel] {x}" },
  })};`;

type Message = Record<string, unknown>;

/** One browser: a background worker that posts to `posts`, and a way to watch videos in a tab. */
function browser() {
  const posts: Message[] = [];
  const store: Record<string, unknown> = { key: `ilx_${"a".repeat(43)}` };
  let onMessage: (msg: Message, sender: unknown, reply: (r: unknown) => void) => boolean = () => false;
  let badge = "";
  const chrome = {
    storage: {
      local: {
        get: async (keys: string | string[]) =>
          structuredClone(Object.fromEntries([keys].flat().filter((k) => k in store).map((k) => [k, store[k]]))),
        set: async (v: Record<string, unknown>) => void Object.assign(store, structuredClone(v)),
        remove: async (k: string) => void delete store[k],
      },
    },
    action: { setBadgeText: async ({ text }: { text: string }) => void (badge = text), setBadgeBackgroundColor: async () => {} },
    runtime: { onMessage: { addListener: (fn: typeof onMessage) => void (onMessage = fn) } },
  };
  vm.runInContext(
    script("background.js"),
    vm.createContext({
      chrome,
      fetch: async (_url: string, init: { body: string }) => {
        posts.push(JSON.parse(init.body));
        return { ok: true, status: 200, json: async () => ({ ok: true }) };
      },
    }),
  );
  const send = (msg: Message) => new Promise<Message>((resolve) => void onMessage(msg, null, (r) => resolve(r as Message)));

  /** Open a video and play it for `beats` heartbeats; the page's own data is for `pageVideo`. */
  async function watch(path: string, title: string, tracks: Track[], { beats = 5, inPage = false } = {}) {
    const id = youTubeVideoId(`https://www.youtube.com${path}`)!;
    const own = playerHtml(id, title, tracks);
    let tick = () => {};
    let now = 1_000_000;
    const url = new URL(`https://www.youtube.com${path}`);
    const ctx = vm.createContext({
      URL,
      location: { href: url.href, hostname: url.hostname, pathname: url.pathname, origin: url.origin },
      Date: { now: () => now },
      MutationObserver: class {
        observe() {}
      },
      setInterval: (fn: () => void) => void (tick = fn),
      document: {
        hidden: false,
        title: `${title} - YouTube`,
        scripts: [{ textContent: inPage ? own : playerHtml("zzzzzzzzzzz", "An earlier video", [asr("ja")]) }],
        querySelector: () => null,
        querySelectorAll: (sel: string) => (sel === "video" ? [{ paused: false, ended: false, readyState: 4 }] : []),
        addEventListener: () => {},
      },
      fetch: async (u: string) =>
        u.includes("/watch?v=") ? { ok: true, text: async () => own } : { ok: true, json: async () => ({ events: [] }) },
      chrome: { runtime: { sendMessage: (m: Message) => void sent.push(send(structuredClone(m))) } },
    });
    const sent: Promise<unknown>[] = [];
    ctx.window = ctx;
    ctx.addEventListener = () => {};
    vm.runInContext(script("language.js"), ctx);
    vm.runInContext(script("content.js"), ctx);
    for (let i = 0; i < beats; i += 1) {
      now += 15_000;
      tick();
      await settle();
    }
    await Promise.all(sent);
  }

  return { posts, send, watch, badge: () => badge };
}

describe("auto-tracking YouTube", () => {
  it("logs a Japanese video with an English title", async () => {
    const b = browser();
    await b.watch("/watch?v=aaaaaaaaaaa", "Let's Go Find Spring", [asr("ja"), uploaded("en")], { inPage: true });
    expect(b.badge()).toBe("1m");
    await b.send({ type: "flushAutoNow" });
    expect(b.posts).toHaveLength(1);
    expect(b.posts[0]).toMatchObject({ title: "Let's Go Find Spring", durationSeconds: 75, japanese: "detected" });
  });

  it("keeps an English Short out, and logs it on request", async () => {
    const b = browser();
    await b.watch("/shorts/bbbbbbbbbbb", "This Phone Mod HAS A VIRUS", [asr("en")]);
    expect(b.badge()).toBe("");
    expect(await b.send({ type: "getAutoStatus" })).toMatchObject({ sessionLoggable: false });
    await b.send({ type: "flushAutoNow" });
    expect(b.posts).toHaveLength(0);

    // Watched again: one row, with both stretches of time.
    await b.watch("/shorts/bbbbbbbbbbb", "This Phone Mod HAS A VIRUS", [asr("en")]);
    await b.send({ type: "flushAutoNow" });
    const key = "youtube:https://www.youtube.com/watch?v=bbbbbbbbbbb";
    expect((await b.send({ type: "getAutoStatus" })).skipped).toEqual([{ key, title: "This Phone Mod HAS A VIRUS", seconds: 150 }]);

    expect(await b.send({ type: "logSkipped", key })).toEqual({ ok: true, seconds: 150 });
    expect(b.posts).toHaveLength(1);
    expect(b.posts[0]).toMatchObject({ durationSeconds: 150, japanese: "confirmed" });
    expect((await b.send({ type: "getAutoStatus" })).skipped).toEqual([]);

    // And from now on that video counts.
    await b.watch("/shorts/bbbbbbbbbbb", "This Phone Mod HAS A VIRUS", [asr("en")]);
    await b.send({ type: "flushAutoNow" });
    expect(b.posts).toHaveLength(2);
  });

  it("goes by the title when there are no captions, and can drop a skipped video", async () => {
    const b = browser();
    await b.watch("/watch?v=ccccccccccc", "無人島 Wi-Fi", []);
    await b.watch("/watch?v=ddddddddddd", "My BEST Chess move of ALL TIME!", []);
    await b.send({ type: "flushAutoNow" });
    expect(b.posts.map((p) => p.title)).toEqual(["無人島 Wi-Fi"]);
    await b.send({ type: "dismissSkipped", key: "youtube:https://www.youtube.com/watch?v=ddddddddddd" });
    expect((await b.send({ type: "getAutoStatus" })).skipped).toEqual([]);
  });
});
