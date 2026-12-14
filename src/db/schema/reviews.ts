import { relations } from "drizzle-orm";
import { boolean, index, pgTable, smallint, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { mediaItems } from "./app";
import { user } from "./auth";

/**
 * Learner impressions & short reviews on a media item, optionally spoiler-tagged
 * and annotated with their JLPT level / status at the time. One review per (mediaItem, user).
 */
export const mediaReviews = pgTable(
  "media_reviews",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    mediaItemId: uuid("media_item_id")
      .notNull()
      .references(() => mediaItems.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    body: text("body").notNull(),
    hasSpoiler: boolean("has_spoiler").notNull().default(false),
    jlptLevel: text("jlpt_level"),
    statusTag: text("status_tag"),
    rating: smallint("rating"),
    hidden: boolean("hidden").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("media_reviews_media_user_idx").on(t.mediaItemId, t.userId),
    index("media_reviews_media_created_idx").on(t.mediaItemId, t.createdAt.desc()),
    index("media_reviews_user_idx").on(t.userId),
  ],
);

export const mediaReviewsRelations = relations(mediaReviews, ({ one }) => ({
  mediaItem: one(mediaItems, { fields: [mediaReviews.mediaItemId], references: [mediaItems.id] }),
  user: one(user, { fields: [mediaReviews.userId], references: [user.id] }),
}));
