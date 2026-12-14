import { relations } from "drizzle-orm";
import { boolean, index, pgTable, primaryKey, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { immersionSessions } from "./app";
import { user } from "./auth";

/** Directed follow edge. Following is one-way and needs no approval; private profiles are hidden from feeds. */
export const follows = pgTable(
  "follows",
  {
    followerId: text("follower_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    followingId: text("following_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.followerId, t.followingId] }),
    index("follows_following_idx").on(t.followingId),
  ],
);

/** A "nice session" reaction — the only social signal on a session, kept deliberately simple. */
export const sessionKudos = pgTable(
  "session_kudos",
  {
    sessionId: uuid("session_id")
      .notNull()
      .references(() => immersionSessions.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.sessionId, t.userId] }),
    index("session_kudos_session_idx").on(t.sessionId),
    // kudosByUser filters by user_id alone (plus an inArray on session_id); the PK and
    // the index above are both session_id-first, so neither can serve a user_id lookup.
    index("session_kudos_user_idx").on(t.userId),
  ],
);

/** A short reply on an immersion session in the community feed. */
export const sessionComments = pgTable(
  "session_comments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => immersionSessions.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    body: text("body").notNull(),
    hidden: boolean("hidden").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("session_comments_session_created_idx").on(t.sessionId, t.createdAt),
    index("session_comments_user_idx").on(t.userId),
  ],
);

export const followsRelations = relations(follows, ({ one }) => ({
  follower: one(user, { fields: [follows.followerId], references: [user.id], relationName: "follower" }),
  following: one(user, { fields: [follows.followingId], references: [user.id], relationName: "following" }),
}));

export const sessionKudosRelations = relations(sessionKudos, ({ one }) => ({
  session: one(immersionSessions, { fields: [sessionKudos.sessionId], references: [immersionSessions.id] }),
  user: one(user, { fields: [sessionKudos.userId], references: [user.id] }),
}));

export const sessionCommentsRelations = relations(sessionComments, ({ one }) => ({
  session: one(immersionSessions, { fields: [sessionComments.sessionId], references: [immersionSessions.id] }),
  user: one(user, { fields: [sessionComments.userId], references: [user.id] }),
}));
