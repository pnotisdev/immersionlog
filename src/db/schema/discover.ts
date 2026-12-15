import { index, integer, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { user } from "./auth";

/** "Not interested" on a personalized Discover rail. Keyed like a Discover tile, so no media item is needed. */
export const userDismissedMedia = pgTable(
  "user_dismissed_media",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    source: text("source").notNull(),
    sourceId: text("source_id").notNull(),
    /** The Jiten deck behind the tile, when there is one: shelves exclude by deck. */
    deckId: integer("deck_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.source, t.sourceId] })],
);

/** A named /discover/[medium] filter combination. `query` is the canonical query string (src/lib/discover-filters.ts). */
export const userSavedFilters = pgTable(
  "user_saved_filters",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    medium: text("medium").notNull(),
    query: text("query").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("user_saved_filters_user_idx").on(t.userId, t.createdAt.desc()), uniqueIndex("user_saved_filters_name_idx").on(t.userId, t.name)],
);
