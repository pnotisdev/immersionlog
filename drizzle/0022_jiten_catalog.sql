-- Jiten.moe catalog mirror (src/db/schema/jiten.ts). The 0019 snapshot predates the
-- hand-written 0020/0021 migrations, so drizzle-kit also emitted their enum values and
-- user/clubs columns here; those statements were removed (already applied) and the
-- 0022 snapshot now includes them.
CREATE TABLE "jiten_deck_links" (
	"deck_id" integer NOT NULL,
	"link_type" smallint NOT NULL,
	"source" text NOT NULL,
	"source_id" text,
	"url" text NOT NULL,
	CONSTRAINT "jiten_deck_links_deck_id_url_pk" PRIMARY KEY("deck_id","url")
);
--> statement-breakpoint
CREATE TABLE "jiten_decks" (
	"deck_id" integer PRIMARY KEY NOT NULL,
	"parent_deck_id" integer,
	"child_order" integer,
	"media_type" smallint NOT NULL,
	"original_title" text NOT NULL,
	"romaji_title" text,
	"english_title" text,
	"aliases" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"description" text,
	"cover_url" text,
	"release_date" date,
	"creation_date" timestamp with time zone,
	"children_deck_count" integer DEFAULT 0 NOT NULL,
	"difficulty" smallint,
	"difficulty_raw" real,
	"difficulty_override" real,
	"difficulty_algorithmic" real,
	"character_count" integer,
	"word_count" integer,
	"unique_word_count" integer,
	"unique_word_used_once_count" integer,
	"unique_kanji_count" integer,
	"unique_kanji_used_once_count" integer,
	"sentence_count" integer,
	"speech_duration" bigint,
	"speech_mora_count" integer,
	"speech_speed" real,
	"runtime_seconds" integer,
	"median_child_runtime_seconds" integer,
	"average_sentence_length" real,
	"dialogue_percentage" real,
	"external_rating" real,
	"popularity_rank" integer,
	"popularity_global_rank" integer,
	"genres" jsonb,
	"tags" jsonb,
	"relationships" jsonb,
	"search_text" text,
	"has_detail" boolean DEFAULT false NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	"detail_synced_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "jiten_sync_state" (
	"key" text PRIMARY KEY NOT NULL,
	"value" jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "jpdb_decks" (
	"media_type" text NOT NULL,
	"jpdb_id" integer NOT NULL,
	"url" text NOT NULL,
	"title" text NOT NULL,
	"title_native" text,
	"difficulty" real,
	"character_count" integer,
	"unique_words" integer,
	"unique_kanji" integer,
	"imported_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "jpdb_decks_media_type_jpdb_id_pk" PRIMARY KEY("media_type","jpdb_id")
);
--> statement-breakpoint
ALTER TABLE "jiten_deck_links" ADD CONSTRAINT "jiten_deck_links_deck_id_jiten_decks_deck_id_fk" FOREIGN KEY ("deck_id") REFERENCES "public"."jiten_decks"("deck_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "jiten_deck_links_source_idx" ON "jiten_deck_links" USING btree ("source","source_id");--> statement-breakpoint
CREATE INDEX "jiten_decks_parent_idx" ON "jiten_decks" USING btree ("parent_deck_id");--> statement-breakpoint
CREATE INDEX "jiten_decks_media_type_idx" ON "jiten_decks" USING btree ("media_type");--> statement-breakpoint
CREATE INDEX "jiten_decks_popularity_idx" ON "jiten_decks" USING btree ("popularity_global_rank");
--> statement-breakpoint
-- Optional trigram index for title search. Postgres with pg_trgm (Neon has it) gets an
-- indexed LIKE '%…%'; PGlite has no pg_trgm and the exception is swallowed, so search
-- there scans the (top-level, ~20k) rows instead. Not tracked in the drizzle snapshot.
DO $$
BEGIN
  CREATE EXTENSION IF NOT EXISTS pg_trgm;
  CREATE INDEX IF NOT EXISTS "jiten_decks_search_trgm_idx" ON "jiten_decks" USING gin ("search_text" gin_trgm_ops) WHERE "search_text" IS NOT NULL;
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'pg_trgm unavailable, skipping jiten_decks_search_trgm_idx: %', SQLERRM;
END $$;
