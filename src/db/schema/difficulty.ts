import { index, integer, pgTable, primaryKey, real, smallint, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { mediaItems } from "./app";
import { user } from "./auth";

/**
 * One user's "how hard is this" vote on a media item, 1 (very easy) - 5 (very hard).
 * Same composite-PK vote shape as follows/sessionKudos (src/db/schema/social.ts) — one
 * row per (item, user), upserted in place rather than accumulating a history.
 */
export const mediaDifficultyVotes = pgTable(
  "media_difficulty_votes",
  {
    mediaItemId: uuid("media_item_id")
      .notNull()
      .references(() => mediaItems.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    value: smallint("value").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.mediaItemId, t.userId] }),
    index("media_difficulty_votes_media_idx").on(t.mediaItemId),
  ],
);

/**
 * Head-to-head pairwise difficulty comparison by a user between two media items.
 * Stored canonically with itemAId < itemBId:
 *   result = -1 => item A is harder
 *   result =  0 => about the same
 *   result =  1 => item B is harder
 */
export const mediaDifficultyComparisons = pgTable(
  "media_difficulty_comparisons",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    itemAId: uuid("item_a_id")
      .notNull()
      .references(() => mediaItems.id, { onDelete: "cascade" }),
    itemBId: uuid("item_b_id")
      .notNull()
      .references(() => mediaItems.id, { onDelete: "cascade" }),
    result: smallint("result").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.itemAId, t.itemBId] }),
    index("media_diff_comp_a_idx").on(t.itemAId),
    index("media_diff_comp_b_idx").on(t.itemBId),
  ],
);

/**
 * Community pairwise Elo difficulty rating per media item (seeded from Jiten's
 * 0-5 estimate -> 1000-2000 Elo, default 1500 when unscored).
 */
export const mediaDifficultyRatings = pgTable("media_difficulty_ratings", {
  mediaItemId: uuid("media_item_id")
    .primaryKey()
    .references(() => mediaItems.id, { onDelete: "cascade" }),
  elo: real("elo").notNull().default(1500),
  comparisons: integer("comparisons").notNull().default(0),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
