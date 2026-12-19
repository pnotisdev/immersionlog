import { index, jsonb, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { immersionSessions, mediaItems } from "./app";
import { user } from "./auth";
import type { ListeningSample } from "@/lib/listening";

// A session can contain several offline extension uploads. Keep the samples private
// and separate from session rows used by feeds, exports and public profile queries.
export const listeningSamples = pgTable(
  "listening_samples",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => immersionSessions.id, { onDelete: "cascade" }),
    mediaItemId: uuid("media_item_id").references(() => mediaItems.id, { onDelete: "cascade" }),
    data: jsonb("data").$type<ListeningSample>().notNull(),
  },
  (t) => [index("listening_session_idx").on(t.sessionId)],
);

export const titleVocabulary = pgTable("title_vocabulary", {
  mediaItemId: uuid("media_item_id")
    .primaryKey()
    .references(() => mediaItems.id, { onDelete: "cascade" }),
  // Dictionary forms of caption content words (src/lib/japanese-words.ts) and their counts.
  words: jsonb("words").$type<Record<string, number>>().notNull(),
  // Hiragana readings of the words above that are written with kanji.
  readings: jsonb("readings").$type<Record<string, string>>().notNull().default({}),
});

export const vocabularyLists = pgTable("vocabulary_lists", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  known: jsonb("known").$type<string[]>().notNull(),
  studying: jsonb("studying").$type<string[]>().notNull(),
  // Hiragana readings of listed words written with kanji, so kana captions can match them.
  readings: jsonb("readings").$type<Record<string, string>>().notNull().default({}),
});
