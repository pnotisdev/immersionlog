import { bigint, boolean, date, index, integer, jsonb, pgTable, primaryKey, real, smallint, text, timestamp } from "drizzle-orm/pg-core";

/**
 * Local mirror of the Jiten.moe catalog (decks, sub-decks, cross-links), filled by
 * `pnpm sync:jiten` (scripts/sync-jiten.ts → src/lib/jiten-sync.ts) so that search,
 * sub-deck listing, deck linking and auto-enrichment read Postgres instead of calling
 * api.jiten.moe on user requests. Read/write helpers: src/lib/jiten-catalog.ts.
 *
 * Deliberately separate from media_items: listPublicTitles (src/lib/titles.ts) and the
 * sitemap treat shared media_items with Jiten character counts as public pages, so tens
 * of thousands of mirrored decks there would flood /titles and duplicate the AniList /
 * VNDB / Jikan / Syosetu rows. A deck only reaches media_items when a user adds or links it.
 *
 * Jiten's difficulty numbers are Jiten's own estimate and are never mixed with the
 * community vote (media_difficulty_votes).
 */
export const jitenDecks = pgTable(
  "jiten_decks",
  {
    deckId: integer("deck_id").primaryKey(),
    /** Set on sub-decks (episodes, volumes). No foreign key: children can arrive before their parent. */
    parentDeckId: integer("parent_deck_id"),
    /** Position in the parent's sub-deck listing (Jiten's own order), for paging children locally. */
    childOrder: integer("child_order"),
    /** Jiten's numeric media type (1 anime … 10 audio; see JITEN_TO_TYPE in src/lib/sources/jiten-deck.ts). */
    mediaType: smallint("media_type").notNull(),
    originalTitle: text("original_title").notNull(),
    romajiTitle: text("romaji_title"),
    englishTitle: text("english_title"),
    /** Only the list endpoint returns aliases; detail payloads leave them as they were. */
    aliases: jsonb("aliases").$type<string[]>().notNull().default([]),
    description: text("description"),
    /** https://cdn.jiten.moe/… only; anything else (child decks' "nocover.jpg") is null. */
    coverUrl: text("cover_url"),
    releaseDate: date("release_date", { mode: "string" }),
    creationDate: timestamp("creation_date", { withTimezone: true }),
    childrenDeckCount: integer("children_deck_count").notNull().default(0),

    // Difficulty: 0–5 scale. Jiten's "-1 = not computed / no override" sentinels are stored as null.
    difficulty: smallint("difficulty"),
    difficultyRaw: real("difficulty_raw"),
    difficultyOverride: real("difficulty_override"),
    difficultyAlgorithmic: real("difficulty_algorithmic"),

    characterCount: integer("character_count"),
    wordCount: integer("word_count"),
    uniqueWordCount: integer("unique_word_count"),
    uniqueWordUsedOnceCount: integer("unique_word_used_once_count"),
    uniqueKanjiCount: integer("unique_kanji_count"),
    uniqueKanjiUsedOnceCount: integer("unique_kanji_used_once_count"),
    sentenceCount: integer("sentence_count"),

    /** Milliseconds of speech. */
    speechDuration: bigint("speech_duration", { mode: "number" }),
    speechMoraCount: integer("speech_mora_count"),
    /** Mora per minute. */
    speechSpeed: real("speech_speed"),
    runtimeSeconds: integer("runtime_seconds"),
    medianChildRuntimeSeconds: integer("median_child_runtime_seconds"),
    /** Null when Jiten hides it (hideAverageSentenceLength). */
    averageSentenceLength: real("average_sentence_length"),
    /** Null when Jiten hides it (hideDialoguePercentage). */
    dialoguePercentage: real("dialogue_percentage"),

    externalRating: real("external_rating"),
    popularityRank: integer("popularity_rank"),
    popularityGlobalRank: integer("popularity_global_rank"),
    genres: jsonb("genres").$type<number[]>(),
    tags: jsonb("tags").$type<{ tagId: number; name: string; percentage: number }[]>(),
    relationships: jsonb("relationships").$type<{ targetDeckId: number; relationshipType: number; isInverse: boolean }[]>(),

    /**
     * Every title and alias of a top-level deck, one per line, NFKC-folded, lowercased and
     * stripped of spaces/punctuation (compactTitle in src/lib/jiten-catalog.ts). Null on
     * sub-decks ("Episode 3" is never searched). Postgres also gets a trigram index on it
     * when pg_trgm is available (see the migration); PGlite just scans the top-level rows.
     */
    searchText: text("search_text"),

    /** Fields came from a full deck payload and, when it has sub-decks, all of them are mirrored. */
    hasDetail: boolean("has_detail").notNull().default(false),
    syncedAt: timestamp("synced_at", { withTimezone: true }).notNull().defaultNow(),
    detailSyncedAt: timestamp("detail_synced_at", { withTimezone: true }),
  },
  (t) => [
    index("jiten_decks_parent_idx").on(t.parentDeckId),
    index("jiten_decks_media_type_idx").on(t.mediaType),
    index("jiten_decks_popularity_idx").on(t.popularityGlobalRank),
  ],
);

/**
 * A deck's `links`, normalized. `source` is a MediaSource ("anilist", "jikan", "vndb",
 * "tmdb", "syosetu", …) with `sourceId` in exactly the form media_items.source_id uses
 * for that source, so (source, source_id) joins straight onto media_items. Links with
 * no immersionlog source keep a descriptive key ("igdb", "amazon", "kakuyomu", "web")
 * and a null sourceId.
 */
export const jitenDeckLinks = pgTable(
  "jiten_deck_links",
  {
    deckId: integer("deck_id")
      .notNull()
      .references(() => jitenDecks.deckId, { onDelete: "cascade" }),
    linkType: smallint("link_type").notNull(),
    source: text("source").notNull(),
    sourceId: text("source_id"),
    url: text("url").notNull(),
  },
  (t) => [primaryKey({ columns: [t.deckId, t.url] }), index("jiten_deck_links_source_idx").on(t.source, t.sourceId)],
);

/** Sync checkpoints and run stats, one JSON value per key (src/lib/jiten-sync.ts). */
export const jitenSyncState = pgTable("jiten_sync_state", {
  key: text("key").primaryKey(),
  value: jsonb("value").$type<Record<string, unknown>>().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * JPDB difficulty/stats, filled ONLY by the offline `pnpm import:jpdb <file>` from a
 * file the operator is authorized to use. Nothing in this app fetches jpdb.io: its terms
 * forbid automated access (src/lib/sources/jpdb.ts). `mediaType` is JPDB's URL segment
 * ("anime", "visual-novel", …), so (mediaType, jpdbId) maps back to a jpdb.io page.
 */
export const jpdbDecks = pgTable(
  "jpdb_decks",
  {
    mediaType: text("media_type").notNull(),
    jpdbId: integer("jpdb_id").notNull(),
    url: text("url").notNull(),
    title: text("title").notNull(),
    titleNative: text("title_native"),
    difficulty: real("difficulty"),
    characterCount: integer("character_count"),
    uniqueWords: integer("unique_words"),
    uniqueKanji: integer("unique_kanji"),
    importedAt: timestamp("imported_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.mediaType, t.jpdbId] })],
);
