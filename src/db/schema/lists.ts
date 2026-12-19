import { relations } from "drizzle-orm";
import {
  type AnyPgColumn,
  boolean,
  index,
  integer,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { mediaItems } from "./app";
import { user } from "./auth";

export const LIST_VISIBILITIES = ["public", "unlisted", "private"] as const;
export type ListVisibility = (typeof LIST_VISIBILITIES)[number];
export const listVisibilityEnum = pgEnum("list_visibility", LIST_VISIBILITIES);

/** A member's curated list of titles: a ranked ladder, or a loose collection. */
export const mediaLists = pgTable(
  "media_lists",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    slug: text("slug").notNull().unique(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    description: text("description"),
    visibility: listVisibilityEnum("visibility").notNull().default("public"),
    /** Numbered 1, 2, 3… rather than an unordered collection. */
    isRanked: boolean("is_ranked").notNull().default(true),
    /** Set by the owner, or automatically as soon as an 18+ title is on the list. */
    isNsfw: boolean("is_nsfw").notNull().default(false),
    tags: text("tags").array().notNull().default([]),
    // Denormalized, recounted inside the transaction that changes them.
    itemCount: integer("item_count").notNull().default(0),
    likeCount: integer("like_count").notNull().default(0),
    bookmarkCount: integer("bookmark_count").notNull().default(0),
    /** Moderation, same meaning as clubs.hidden: only the owner and admins still see it. */
    hidden: boolean("hidden").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("media_lists_explore_idx").on(t.visibility, t.hidden, t.likeCount.desc()),
    index("media_lists_user_idx").on(t.userId, t.updatedAt.desc()),
    index("media_lists_nsfw_idx").on(t.isNsfw),
  ],
);

export const mediaListItems = pgTable(
  "media_list_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    listId: uuid("list_id")
      .notNull()
      .references(() => mediaLists.id, { onDelete: "cascade" }),
    mediaItemId: uuid("media_item_id")
      .notNull()
      .references(() => mediaItems.id, { onDelete: "cascade" }),
    /** 0-based. */
    position: integer("position").notNull(),
    note: text("note"),
    /** A heading shown above this title: it starts a section ("Phase 1") that runs to the next one. */
    section: text("section"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("media_list_items_unique_idx").on(t.listId, t.mediaItemId),
    index("media_list_items_position_idx").on(t.listId, t.position),
    // "Appears in N lists" on a title's page looks up by media item alone.
    index("media_list_items_media_idx").on(t.mediaItemId),
  ],
);

export const mediaListLikes = pgTable(
  "media_list_likes",
  {
    listId: uuid("list_id")
      .notNull()
      .references(() => mediaLists.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.listId, t.userId] })],
);

export const mediaListBookmarks = pgTable(
  "media_list_bookmarks",
  {
    listId: uuid("list_id")
      .notNull()
      .references(() => mediaLists.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.listId, t.userId] }), index("media_list_bookmarks_user_idx").on(t.userId, t.createdAt.desc())],
);

export const mediaListComments = pgTable(
  "media_list_comments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    listId: uuid("list_id")
      .notNull()
      .references(() => mediaLists.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** One level of replies: always a top-level comment. */
    parentId: uuid("parent_id").references((): AnyPgColumn => mediaListComments.id, { onDelete: "cascade" }),
    body: text("body").notNull(),
    hasSpoiler: boolean("has_spoiler").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("media_list_comments_list_idx").on(t.listId, t.createdAt)],
);

export const mediaListsRelations = relations(mediaLists, ({ one, many }) => ({
  owner: one(user, { fields: [mediaLists.userId], references: [user.id] }),
  items: many(mediaListItems),
}));

export const mediaListItemsRelations = relations(mediaListItems, ({ one }) => ({
  list: one(mediaLists, { fields: [mediaListItems.listId], references: [mediaLists.id] }),
  mediaItem: one(mediaItems, { fields: [mediaListItems.mediaItemId], references: [mediaItems.id] }),
}));
