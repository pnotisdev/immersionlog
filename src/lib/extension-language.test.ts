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
  classifyAudio(lang: string | null | undefined): string;
  youTubeVideoId(href: string): string | null;
}

const { classifyYouTube, classifyAudio, youTubeVideoId } = (() => {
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

it("goes by the audio track's language on Netflix", () => {
  expect(classifyAudio("ja")).toBe("japanese");
  expect(classifyAudio("ja-JP")).toBe("japanese");
  expect(classifyAudio("en")).toBe("other");
  expect(classifyAudio("jav")).toBe("other");
  expect(classifyAudio("")).toBe("unclear");
  expect(classifyAudio(undefined)).toBe("unclear");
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
  let access = "";
  let badge = "";
  const chrome = {
    storage: {
      local: {
        get: async (keys: string | string[]) =>
          structuredClone(
            Object.fromEntries(
              [keys]
                .flat()
                .filter((k) => k in store)
                .map((k) => [k, store[k]]),
            ),
          ),
        set: async (v: Record<string, unknown>) => void Object.assign(store, structuredClone(v)),
        remove: async (k: string) => void delete store[k],
        setAccessLevel: async ({ accessLevel }: { accessLevel: string }) => void (access = accessLevel),
      },
    },
    action: { setBadgeText: async ({ text }: { text: string }) => void (badge = text), setBadgeBackgroundColor: async () => {} },
    runtime: { onMessage: { addListener: (fn: typeof onMessage) => void (onMessage = fn) }, getURL: (path: string) => `chrome-extension://abcdef/${path}` },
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
  /** From the popup, unless another page's address is given; `ignored` when the extension won't answer it. */
  const send = (msg: Message, url = "chrome-extension://abcdef/popup.html") =>
    new Promise<Message>((resolve) => {
      if (!onMessage(msg, { url }, (r) => resolve(r as Message))) resolve({ ignored: true });
    });

  /** Open a video and play it for `beats` heartbeats; the page's own data is for `pageVideo`. */
  async function watch(path: string, title: string, tracks: Track[], { beats = 5, inPage = false, measured = false } = {}) {
    const id = youTubeVideoId(`https://www.youtube.com${path}`)!;
    const own = playerHtml(id, title, tracks);
    let tick = () => {};
    let sample = () => {};
    const video = { paused: false, ended: false, readyState: 4, duration: 300, playbackRate: 2, currentTime: 0 };
    let now = 1_000_000;
    const url = new URL(`https://www.youtube.com${path}`);
    const ctx = vm.createContext({
      URL,
      location: { href: url.href, hostname: url.hostname, pathname: url.pathname, origin: url.origin },
      Date: class extends Date {
        static now() {
          return now;
        }
      },
      MutationObserver: class {
        observe() {}
      },
      setInterval: (fn: () => void, ms: number) => {
        if (ms === 1000) sample = fn;
        else tick = fn;
      },
      document: {
        hidden: false,
        title: `${title} - YouTube`,
        scripts: [{ textContent: inPage ? own : playerHtml("zzzzzzzzzzz", "An earlier video", [asr("ja")]) }],
        querySelector: () => null,
        querySelectorAll: (sel: string) => (sel === "video" ? (measured ? [video] : [{ paused: false, ended: false, readyState: 4 }]) : []),
        addEventListener: () => {},
      },
      fetch: async (u: string) =>
        u.includes("/watch?v=")
          ? { ok: true, text: async () => own }
          : {
              ok: true,
              json: async () => ({ events: [{ tStartMs: 1000, dDurationMs: 5000, segs: [{ utf8: "今日はいい天気ですね。" }] }] }),
            },
      chrome: { runtime: { sendMessage: (m: Message) => void sent.push(send(structuredClone(m), url.href)) } },
    });
    const sent: Promise<unknown>[] = [];
    ctx.window = ctx;
    ctx.addEventListener = () => {};
    vm.runInContext(script("language.js"), ctx);
    vm.runInContext(script("content.js"), ctx);
    for (let i = 0; i < beats; i += 1) {
      for (let j = 0; j < 15; j++) {
        now += 1000;
        video.currentTime += 2;
        sample();
      }
      tick();
      await settle();
    }
    await Promise.all(sent);
  }

  return { posts, send, watch, badge: () => badge, access: () => access };
}

describe("what a page can do", () => {
  it("reports what's playing, but reads and changes nothing", async () => {
    const b = browser();
    await b.watch("/shorts/bbbbbbbbbbb", "This Phone Mod HAS A VIRUS", [asr("en")]);
    await b.send({ type: "flushAutoNow" });
    const key = "youtube:https://www.youtube.com/watch?v=bbbbbbbbbbb";
    for (const type of ["getAutoStatus", "updateAutoSettings", "flushAutoNow", "logSkipped", "dismissSkipped", "trackMokuroTab"]) {
      for (const url of ["https://www.youtube.com/", "https://chrome-extension.example/abcdef/", ""]) expect(await b.send({ type, key, patch: { enabled: false } }, url), type).toEqual({ ignored: true });
    }
    expect(b.posts).toHaveLength(0);
    expect(await b.send({ type: "getAutoStatus" })).toMatchObject({ settings: { enabled: true }, skipped: [{ key }] });
    expect(b.access()).toBe("TRUSTED_CONTEXTS");
  });
});

describe("auto-tracking YouTube", () => {
  it("retains runtime and rate when captions are absent", async () => {
    const b = browser();
    await b.watch("/watch?v=aaaaaaaaaaa", "日本語の動画", [], { measured: true });
    await b.send({ type: "flushAutoNow" });
    expect(b.posts[0]).toMatchObject({ durationSeconds: 75, playback: { runtime: 300, runs: [[0, 150, 2, null]] } });
    expect(b.posts[0].transcript).toBeUndefined();
  });

  it("logs a Japanese video with an English title", async () => {
    const b = browser();
    await b.watch("/watch?v=aaaaaaaaaaa", "Let's Go Find Spring", [asr("ja"), uploaded("en")], { inPage: true });
    expect(b.badge()).toBe("1m");
    await b.send({ type: "flushAutoNow" });
    expect(b.posts).toHaveLength(1);
    expect(b.posts[0]).toMatchObject({
      title: "Let's Go Find Spring",
      durationSeconds: 75,
      japanese: "detected",
      transcript: { captionSource: "youtube_auto", text: expect.stringContaining("00:00:01.000 --> 00:00:06.000") },
    });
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

describe("auto-tracking Netflix", () => {
  const play = async (b: ReturnType<typeof browser>, id: string, language: string) => {
    for (let i = 0; i < 4; i++) {
      await b.send({
        type: "heartbeat",
        site: "netflix",
        tool: "extension",
        mediaType: "anime",
        key: `netflix:${id}`,
        url: `https://www.netflix.com/watch/${id}`,
        title: `Show ${id}`,
        language,
        active: true,
        deltaSeconds: 15,
      });
    }
    await b.send({ type: "flushAutoNow" });
  };

  it("logs Japanese audio and holds the rest in the popup", async () => {
    const b = browser();
    await play(b, "1", "japanese");
    expect(b.posts).toHaveLength(1);
    expect(b.posts[0]).toMatchObject({ title: "Show 1", durationSeconds: 60 });

    await play(b, "2", "other");
    await play(b, "3", "unclear");
    expect(b.posts).toHaveLength(1);
    await b.send({ type: "logSkipped", key: "netflix:2" });
    expect(b.posts).toHaveLength(2);
    expect(b.posts[1]).toMatchObject({ title: "Show 2", durationSeconds: 60 });
  });
});
