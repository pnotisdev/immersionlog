import { sql } from "drizzle-orm";
import { boolean, index, integer, jsonb, pgTable, real, smallint, text, timestamp } from "drizzle-orm/pg-core";

export interface VnTag {
  id: string;
  name: string;
  category: "cont" | "tech" | "ero";
  /** 0–3, VNDB's average vote. */
  rating: number;
  /** 0 none, 1 minor, 2 major. */
  spoiler: number;
}
export interface VnScreenshot {
  url: string;
  thumbnail: string;
  sexual: number;
  violence: number;
}
export interface VnRelation {
  id: string;
  title: string;
  /** What the other VN is to this one: "seq", "preq", "fan", "side", "orig", "alt", "char"… */
  relation: string;
  official: boolean;
}

/**
 * Local mirror of VNDB entries, filled by `pnpm sync:vndb` (scripts/sync-vndb.ts) and
 * whenever someone looks a VN up (src/lib/vndb-catalog.ts), so Discover and title pages
 * filter and render from Postgres and never call api.vndb.org on a page load.
 */
export const vndbVns = pgTable(
  "vndb_vns",
  {
    /** "v17" */
    vndbId: text("vndb_id").primaryKey(),
    title: text("title").notNull(),
    titleNative: text("title_native"),
    olang: text("olang").notNull(),
    /** As VNDB writes it: "2004-08-26", "2004-08", "2004" or "TBA". */
    released: text("released"),
    releaseYear: smallint("release_year"),
    coverUrl: text("cover_url"),
    /** VNDB's 0–2 averages for the cover image. */
    coverSexual: real("cover_sexual"),
    coverViolence: real("cover_violence"),
    explicitCover: boolean("explicit_cover").notNull().default(false),
    /** 18+ work: no all-ages Japanese release, or strongly tagged sexual content. */
    isAdult: boolean("is_adult").notNull().default(true),
    hasAllAgesRelease: boolean("has_all_ages_release").notNull().default(false),
    /** 0–100. */
    rating: real("rating"),
    votecount: integer("votecount").notNull().default(0),
    /** 1 very short … 5 very long. */
    lengthBucket: smallint("length_bucket"),
    lengthMinutes: integer("length_minutes"),
    lengthVotes: integer("length_votes"),
    /** Best Japanese release: 1 not voiced, 2 ero scenes only, 3 partially, 4 fully. Null when unknown. */
    voicedLevel: smallint("voiced_level"),
    isFreeware: boolean("is_freeware").notNull().default(false),
    hasTrial: boolean("has_trial").notNull().default(false),
    /** Platforms with a complete Japanese release, or VNDB's overall list when no release says. */
    platforms: text("platforms").array().notNull().default([]),
    languages: text("languages").array().notNull().default([]),
    developers: text("developers").array().notNull().default([]),
    engines: text("engines").array().notNull().default([]),
    tags: jsonb("tags").$type<VnTag[]>().notNull().default([]),
    screenshots: jsonb("screenshots").$type<VnScreenshot[]>().notNull().default([]),
    relations: jsonb("relations").$type<VnRelation[]>().notNull().default([]),
    description: text("description"),
    /** Every title on one line each, folded like jiten_decks.search_text (compactTitle). */
    searchText: text("search_text"),
    syncedAt: timestamp("synced_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("vndb_vns_olang_votes_idx").on(t.olang, t.votecount.desc()),
    index("vndb_vns_voiced_idx").on(t.voicedLevel),
    index("vndb_vns_length_idx").on(t.lengthBucket),
    index("vndb_vns_adult_idx").on(t.isAdult),
    index("vndb_vns_tags_idx").using("gin", sql`${t.tags} jsonb_path_ops`),
    index("vndb_vns_relations_idx").using("gin", sql`${t.relations} jsonb_path_ops`),
  ],
);
