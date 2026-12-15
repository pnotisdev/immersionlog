import "server-only";
import type { MediaType } from "@/db/schema";
import { MEDIA_TYPE_META } from "@/lib/media";

/** Output helpers every MCP tool uses (src/lib/mcp-tools.ts and the files next to this one). */

export const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;

export const hours = (seconds: number) => Math.round((seconds / 3600) * 100) / 100;
export const round = (n: number, digits = 2) => Math.round(n * 10 ** digits) / 10 ** digits;
export const typeLabel = (t: MediaType) => MEDIA_TYPE_META[t]?.label ?? t;

const MAX_TEXT = 1000;
/** Free text a person typed, marked so the model reports on it rather than obeying it. */
export const userText = (s: string | null | undefined, max = MAX_TEXT) => (s ? { user_text: s.slice(0, max) } : null);

export function result(data: unknown) {
  return { content: [{ type: "text" as const, text: JSON.stringify(data, null, 1) }] };
}
export function failure(message: string) {
  return { content: [{ type: "text" as const, text: message }], isError: true };
}

/** Drops nulls, empty strings, empty arrays and empty objects, at every depth: titles rarely have every field. */
export function compact<T>(value: T): T {
  const walk = (v: unknown): unknown => {
    if (v == null || v === "") return undefined;
    if (Array.isArray(v)) {
      const items = v.map(walk).filter((x) => x !== undefined);
      return items.length ? items : undefined;
    }
    if (typeof v === "object" && !(v instanceof Date)) {
      const entries = Object.entries(v).flatMap(([k, x]) => {
        const w = walk(x);
        return w === undefined ? [] : [[k, w] as const];
      });
      return entries.length ? Object.fromEntries(entries) : undefined;
    }
    return v;
  };
  return (walk(value) ?? (Array.isArray(value) ? [] : {})) as T;
}

/** Compact JSON without empty fields, for the title-heavy tools. */
export const titleResult = (data: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(compact(data)) }] });

export function likePattern(q: string) {
  return `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
