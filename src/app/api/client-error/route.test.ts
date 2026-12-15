import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { POST } from "./route";

function makeRequest(body: unknown, ip = "203.0.113.10") {
  return new NextRequest("https://immersionlog.com/api/client-error", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-forwarded-for": ip,
      "user-agent": "Vitest",
    },
    body: JSON.stringify(body),
  });
}

describe("POST /api/client-error", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("silently drops Migaku and extension CSP reports without logging or exhausting crash quota", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const migakuRes = await POST(
      makeRequest(
        {
          "csp-report": {
            "violated-directive": "font-src",
            "blocked-uri": "https://migaku-public-data.migaku.com/fonts/noto-sans-jp/noto-sans-jp-v53-japanese-400.woff2",
            "document-uri": "https://immersionlog.com/dashboard",
          },
        },
        "198.51.100.1",
      ),
    );
    expect(migakuRes.status).toBe(204);

    const extRes = await POST(
      makeRequest(
        {
          "csp-report": {
            "violated-directive": "script-src",
            "blocked-uri": "https://example.com/script.js",
            "source-file": "chrome-extension://abcdefg/content.js",
            "document-uri": "https://immersionlog.com/titles",
          },
        },
        "198.51.100.1",
      ),
    );
    expect(extRes.status).toBe(204);
    expect(errSpy).not.toHaveBeenCalled();
  });

  it("logs real CSP reports and client errors", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const cspRes = await POST(
      makeRequest(
        {
          "csp-report": {
            "violated-directive": "script-src",
            "blocked-uri": "https://evil.example.com/inject.js",
            "document-uri": "https://immersionlog.com/titles",
          },
        },
        "198.51.100.2",
      ),
    );
    expect(cspRes.status).toBe(204);
    expect(errSpy).toHaveBeenCalledTimes(1);
    expect(errSpy.mock.calls[0]?.[0]).toBe("[csp-report]");

    const clientRes = await POST(
      makeRequest(
        {
          message: "Boom",
          path: "/dashboard",
        },
        "198.51.100.2",
      ),
    );
    expect(clientRes.status).toBe(204);
    expect(errSpy).toHaveBeenCalledTimes(2);
    expect(errSpy.mock.calls[1]?.[0]).toBe("[client-error]");
  });
});
