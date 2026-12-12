import { issuer, mcpResource, SCOPES } from "@/lib/oauth";
import { json, preflight } from "@/lib/oauth-http";

/**
 * RFC 9728 protected resource metadata for /api/mcp. Served both at the root and at
 * /.well-known/oauth-protected-resource/api/mcp, since clients try either.
 */
export async function GET(_request: Request, ctx: RouteContext<"/.well-known/oauth-protected-resource/[[...path]]">) {
  const { path } = await ctx.params;
  const suffix = (path ?? []).join("/");
  if (suffix && suffix !== "api/mcp") return json({ error: "not_found" }, 404);
  return json(
    {
      resource: mcpResource(),
      authorization_servers: [issuer()],
      scopes_supported: SCOPES,
      bearer_methods_supported: ["header"],
      resource_name: "immersionlog",
    },
    200,
    { "Cache-Control": "public, max-age=3600" },
  );
}

export const OPTIONS = preflight;
