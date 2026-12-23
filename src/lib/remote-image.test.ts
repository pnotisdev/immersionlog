import { EventEmitter } from "node:events";
import https from "node:https";
import type { LookupFunction } from "node:net";
import { Readable } from "node:stream";
import sharp from "sharp";
import { afterEach, describe, expect, it, vi } from "vitest";
import { coverDataUri, fetchImage, isFetchableImageLink, isPublicAddress, isRasterImage, MAX_BYTES, readCapped } from "./remote-image";
import { getSiteUrl } from "./site";

const png = await sharp({ create: { width: 4, height: 6, channels: 3, background: "#3366cc" } }).png().toBuffer();

type Reply = { status?: number; headers?: Record<string, string>; body?: Buffer };
/** Stands in for the network: answers by link and keeps what was asked for. */
function network(replies: Record<string, Reply>) {
  const asked: string[] = [];
  vi.spyOn(https, "get").mockImplementation(((url: URL, _options: unknown, done: (res: unknown) => void) => {
    asked.push(url.href);
    const { status = 200, headers = { "content-type": "image/png" }, body = png } = replies[url.href] ?? { status: 404 };
    done(Object.assign(Readable.from([body]), { statusCode: status, headers }));
    return new EventEmitter();
  }) as never);
  return asked;
}
afterEach(() => vi.restoreAllMocks());

describe("isPublicAddress", () => {
  it("refuses this machine, private networks and reserved ranges", () => {
    for (const a of ["127.0.0.1", "0.0.0.0", "10.1.2.3", "172.31.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "224.0.0.1", "255.255.255.255"]) expect(isPublicAddress(a), a).toBe(false);
    for (const a of ["::1", "::", "fe80::1", "fd00::1", "ff02::1", "::ffff:127.0.0.1", "64:ff9b::7f00:1", "2002:7f00:1::", "2001:db8::1"]) expect(isPublicAddress(a), a).toBe(false);
    expect(isPublicAddress("not an address")).toBe(false);
  });
  it("allows public ones", () => {
    for (const a of ["1.1.1.1", "172.15.0.1", "172.32.0.1", "2606:4700:4700::1111"]) expect(isPublicAddress(a), a).toBe(true);
  });
});

describe("isFetchableImageLink", () => {
  const ok = (link: string) => isFetchableImageLink(new URL(link));
  it("takes https links to other sites by name", () => {
    expect(ok("https://s4.anilist.co/file/a.jpg")).toBe(true);
  });
  it("refuses other schemes, ports, addresses, logins and this site", () => {
    const own = new URL(getSiteUrl()).hostname;
    for (const link of ["http://s4.anilist.co/a.jpg", "https://s4.anilist.co:8443/a.jpg", "https://127.0.0.1/a.jpg", "https://2130706433/a.jpg", "https://[::1]/a.jpg", "https://u:p@s4.anilist.co/a.jpg", `https://${own}/u/a/card.png`, `https://www.${own}./a.png`]) {
      expect(ok(link), link).toBe(false);
    }
  });
});

describe("fetchImage", () => {
  it("fetches a cover, also behind a redirect to another public site", async () => {
    network({ "https://a.example/1.png": { status: 302, headers: { location: "https://b.example/2.png" } }, "https://b.example/2.png": {} });
    expect(await fetchImage("https://a.example/1.png")).toEqual(png);
  });
  it("checks every redirect, and gives up after a few", async () => {
    const asked = network({
      "https://a.example/in": { status: 302, headers: { location: "http://127.0.0.1:3001/api" } },
      "https://a.example/loop": { status: 302, headers: { location: "/loop" } },
    });
    expect(await fetchImage("https://a.example/in")).toBeNull();
    expect(asked).toEqual(["https://a.example/in"]);
    expect(await fetchImage("https://a.example/loop")).toBeNull();
    expect(asked).toHaveLength(5);
  });
  it("takes nothing but pictures of a sane size", async () => {
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>');
    network({
      "https://a.example/page": { headers: { "content-type": "text/html" } },
      "https://a.example/svg": { body: svg },
      "https://a.example/says-big": { headers: { "content-type": "image/png", "content-length": String(MAX_BYTES + 1) } },
      "https://a.example/is-big": { body: Buffer.concat([png, Buffer.alloc(MAX_BYTES)]) },
    });
    for (const path of ["page", "svg", "says-big", "is-big", "missing"]) expect(await fetchImage(`https://a.example/${path}`), path).toBeNull();
    expect(isRasterImage(svg)).toBe(false);
  });
  it("won't connect to a name that points at this machine", async () => {
    let lookup!: LookupFunction;
    vi.spyOn(https, "get").mockImplementation(((_url: URL, options: { agent: https.Agent }) => {
      lookup = options.agent.options.lookup!;
      throw new Error("enough");
    }) as never);
    expect(await fetchImage("https://a.example/1.png")).toBeNull();
    for (const all of [true, false]) expect(await new Promise((done) => lookup("localhost", { all }, done)), String(all)).toBeInstanceOf(Error);
  });
});

it("stops reading at the limit", async () => {
  let sent = 0;
  const endless = Readable.from((function* () { for (;;) { sent += 1000; yield Buffer.alloc(1000); } })());
  expect(await readCapped(endless, 10_000)).toBeNull();
  expect(sent).toBeLessThan(100_000);
});

it("turns a cover into a JPEG data URI", async () => {
  network({ "https://a.example/1.png": {}, "https://a.example/broken.png": { body: png.subarray(0, 40) } });
  expect(await coverDataUri("https://a.example/1.png", { width: 2 }, 80)).toMatch(/^data:image\/jpeg;base64,/);
  expect(await coverDataUri("https://a.example/broken.png", { width: 2 }, 80)).toBeNull();
});
