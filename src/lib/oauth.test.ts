import { describe, expect, it } from "vitest";
import { isAllowedRedirectUri, isOurResource, mcpResource, parseScope } from "./oauth";

describe("isAllowedRedirectUri", () => {
  it("allows Claude's hosted callbacks exactly", () => {
    expect(isAllowedRedirectUri("https://claude.ai/api/mcp/auth_callback")).toBe(true);
    expect(isAllowedRedirectUri("https://claude.com/api/mcp/auth_callback")).toBe(true);
    expect(isAllowedRedirectUri("https://claude.ai/api/mcp/auth_callback/../x")).toBe(false);
    expect(isAllowedRedirectUri("https://claude.ai.evil.example/api/mcp/auth_callback")).toBe(false);
    expect(isAllowedRedirectUri("http://claude.ai/api/mcp/auth_callback")).toBe(false);
  });

  it("allows loopback on any port, nothing else over http", () => {
    expect(isAllowedRedirectUri("http://localhost:33418/callback")).toBe(true);
    expect(isAllowedRedirectUri("http://127.0.0.1:6274/oauth/callback")).toBe(true);
    expect(isAllowedRedirectUri("http://[::1]:8080/cb")).toBe(true);
    expect(isAllowedRedirectUri("http://localhost.evil.example/cb")).toBe(false);
    expect(isAllowedRedirectUri("http://192.168.1.2/cb")).toBe(false);
  });

  it("rejects fragments, credentials, other schemes and junk", () => {
    expect(isAllowedRedirectUri("http://localhost:1/cb#x")).toBe(false);
    expect(isAllowedRedirectUri("http://user:pw@localhost:1/cb")).toBe(false);
    expect(isAllowedRedirectUri("javascript:alert(1)")).toBe(false);
    expect(isAllowedRedirectUri("https://evil.example/cb")).toBe(false);
    expect(isAllowedRedirectUri("not a url")).toBe(false);
  });
});

describe("parseScope", () => {
  it("defaults to everything, supports read-only, and rejects unknown scopes", () => {
    expect(parseScope(undefined)).toBe("read write lists vocabulary");
    expect(parseScope("")).toBe("read write lists vocabulary");
    expect(parseScope("read vocabulary")).toBe("read vocabulary");
    expect(parseScope("read read")).toBe("read");
    expect(parseScope("read write")).toBe("read write");
    expect(parseScope("admin")).toBeNull();
  });
});

describe("isOurResource", () => {
  it("accepts only this server's MCP endpoint", () => {
    expect(isOurResource(undefined)).toBe(true);
    expect(isOurResource(mcpResource())).toBe(true);
    expect(isOurResource("https://other.example/api/mcp")).toBe(false);
  });
});
