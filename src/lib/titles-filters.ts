import type { MediaType, Unit } from "@/db/schema";

export type LengthBand = "short" | "medium" | "epic";

export const LENGTH_BAND_LABELS: Record<LengthBand, string> = {
  short: "Short / Oneshot",
  medium: "1-cour / Standard",
  epic: "Long / Epic",
};

/**
 * Classifies a title into broad length bands so learners can pick short starters,
 * 1-cour/single-volume reads, or multi-cour / 40+ hour epics.
 */
export function classifyLengthBand(input: {
  type: MediaType;
  totalAmount?: number | null;
  totalUnit?: Unit | null;
  characterCount?: number | null;
  lengthMinutes?: number | null;
  format?: string | null;
}): LengthBand | null {
  const fmt = input.format?.toUpperCase() ?? null;
  if (input.type === "movie" || fmt === "ONE_SHOT" || fmt === "MOVIE") return "short";

  if (typeof input.characterCount === "number" && input.characterCount > 0) {
    if (input.characterCount < 50_000) return "short";
    if (input.characterCount <= 300_000) return "medium";
    return "epic";
  }

  if (typeof input.lengthMinutes === "number" && input.lengthMinutes > 0) {
    if (input.lengthMinutes < 180) return "short";
    if (input.lengthMinutes <= 1200) return "medium";
    return "epic";
  }

  const amt = input.totalAmount ?? null;
  const unit = input.totalUnit ?? null;
  if (amt && amt > 0) {
    if (unit === "characters") {
      if (amt < 50_000) return "short";
      if (amt <= 300_000) return "medium";
      return "epic";
    }
    if (unit === "episodes") {
      if (amt <= 6) return "short";
      if (amt <= 26) return "medium";
      return "epic";
    }
    if (unit === "chapters") {
      if (amt <= 15) return "short";
      if (amt <= 100) return "medium";
      return "epic";
    }
    if (unit === "volumes") {
      if (amt <= 2) return "short";
      if (amt <= 10) return "medium";
      return "epic";
    }
    if (unit === "pages") {
      if (amt <= 150) return "short";
      if (amt <= 450) return "medium";
      return "epic";
    }
  }

  return null;
}

/** Extracts normalized, deduplicated genre/tag labels from item metadata. */
export function extractTitleTags(metadata: Record<string, unknown> | null): string[] {
  if (!metadata) return [];
  const raw: string[] = [];

  for (const key of ["genres", "tags"] as const) {
    const arr = metadata[key];
    if (Array.isArray(arr)) {
      for (const item of arr) {
        if (typeof item === "string" && item.trim()) raw.push(item.trim());
      }
    }
  }

  const details = metadata.details;
  if (details && typeof details === "object") {
    const d = details as Record<string, unknown>;
    for (const k of ["Genres", "Genre", "Tags", "Category"] as const) {
      const val = d[k];
      if (typeof val === "string" && val.trim()) {
        for (const part of val.split(/[,、/／]/)) {
          if (part.trim()) raw.push(part.trim());
        }
      }
    }
  }

  const seen = new Set<string>();
  const out: string[] = [];
  for (const tag of raw) {
    const norm = tag.toLowerCase();
    if (seen.has(norm) || tag.length > 32) continue;
    seen.add(norm);
    out.push(tag);
  }
  return out;
}

/** Checks stored metadata for explicit voiced-VN markers. */
export function isVoicedMetadata(metadata: Record<string, unknown> | null): boolean {
  if (!metadata) return false;
  if (metadata.voiced === true) return true;
  const details = metadata.details;
  if (details && typeof details === "object") {
    const voice = (details as Record<string, unknown>).Voice;
    if (typeof voice === "string" && /voiced|フルボイス|パートボイス/i.test(voice)) return true;
  }
  return false;
}
