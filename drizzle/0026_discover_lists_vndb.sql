-- Discover 2.0, community lists, the VNDB mirror and the three-way adult-content setting.
-- The 0022 snapshot predates the hand-written 0023-0025 migrations, so drizzle-kit also
-- emitted their tables and columns here; those statements were removed (already applied)
-- and the 0026 snapshot now includes them.
CREATE TYPE "public"."list_visibility" AS ENUM('public', 'unlisted', 'private');
--> statement-breakpoint
CREATE TABLE "vndb_vns" (
	"vndb_id" text PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"title_native" text,
	"olang" text NOT NULL,
	"released" text,
	"release_year" smallint,
	"cover_url" text,
	"cover_sexual" real,
	"cover_violence" real,
	"explicit_cover" boolean DEFAULT false NOT NULL,
	"is_adult" boolean DEFAULT true NOT NULL,
	"has_all_ages_release" boolean DEFAULT false NOT NULL,
	"rating" real,
	"votecount" integer DEFAULT 0 NOT NULL,
	"length_bucket" smallint,
	"length_minutes" integer,
	"length_votes" integer,
	"voiced_level" smallint,
	"is_freeware" boolean DEFAULT false NOT NULL,
	"has_trial" boolean DEFAULT false NOT NULL,
	"platforms" text[] DEFAULT '{}' NOT NULL,
	"languages" text[] DEFAULT '{}' NOT NULL,
	"developers" text[] DEFAULT '{}' NOT NULL,
	"engines" text[] DEFAULT '{}' NOT NULL,
	"tags" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"screenshots" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"relations" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"description" text,
	"search_text" text,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "media_list_bookmarks" (
	"list_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "media_list_bookmarks_list_id_user_id_pk" PRIMARY KEY("list_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "media_list_comments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"list_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"parent_id" uuid,
	"body" text NOT NULL,
	"has_spoiler" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "media_list_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"list_id" uuid NOT NULL,
	"media_item_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "media_list_likes" (
	"list_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "media_list_likes_list_id_user_id_pk" PRIMARY KEY("list_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "media_lists" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" text NOT NULL,
	"user_id" text NOT NULL,
	"title" text NOT NULL,
	"description" text,
	"visibility" "list_visibility" DEFAULT 'public' NOT NULL,
	"is_ranked" boolean DEFAULT true NOT NULL,
	"is_nsfw" boolean DEFAULT false NOT NULL,
	"tags" text[] DEFAULT '{}' NOT NULL,
	"item_count" integer DEFAULT 0 NOT NULL,
	"like_count" integer DEFAULT 0 NOT NULL,
	"bookmark_count" integer DEFAULT 0 NOT NULL,
	"hidden" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "media_lists_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "user_dismissed_media" (
	"user_id" text NOT NULL,
	"source" text NOT NULL,
	"source_id" text NOT NULL,
	"deck_id" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_dismissed_media_user_id_source_source_id_pk" PRIMARY KEY("user_id","source","source_id")
);
--> statement-breakpoint
CREATE TABLE "user_saved_filters" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"name" text NOT NULL,
	"medium" text NOT NULL,
	"query" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "nsfw_mode" text DEFAULT 'safe' NOT NULL;
--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "muted_tags" jsonb DEFAULT '[]'::jsonb NOT NULL;
--> statement-breakpoint
ALTER TABLE "media_list_bookmarks" ADD CONSTRAINT "media_list_bookmarks_list_id_media_lists_id_fk" FOREIGN KEY ("list_id") REFERENCES "public"."media_lists"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "media_list_bookmarks" ADD CONSTRAINT "media_list_bookmarks_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "media_list_comments" ADD CONSTRAINT "media_list_comments_list_id_media_lists_id_fk" FOREIGN KEY ("list_id") REFERENCES "public"."media_lists"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "media_list_comments" ADD CONSTRAINT "media_list_comments_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "media_list_comments" ADD CONSTRAINT "media_list_comments_parent_id_media_list_comments_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."media_list_comments"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "media_list_items" ADD CONSTRAINT "media_list_items_list_id_media_lists_id_fk" FOREIGN KEY ("list_id") REFERENCES "public"."media_lists"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "media_list_items" ADD CONSTRAINT "media_list_items_media_item_id_media_items_id_fk" FOREIGN KEY ("media_item_id") REFERENCES "public"."media_items"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "media_list_likes" ADD CONSTRAINT "media_list_likes_list_id_media_lists_id_fk" FOREIGN KEY ("list_id") REFERENCES "public"."media_lists"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "media_list_likes" ADD CONSTRAINT "media_list_likes_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "media_lists" ADD CONSTRAINT "media_lists_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "user_dismissed_media" ADD CONSTRAINT "user_dismissed_media_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "user_saved_filters" ADD CONSTRAINT "user_saved_filters_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "vndb_vns_olang_votes_idx" ON "vndb_vns" USING btree ("olang","votecount" DESC NULLS LAST);
--> statement-breakpoint
CREATE INDEX "vndb_vns_voiced_idx" ON "vndb_vns" USING btree ("voiced_level");
--> statement-breakpoint
CREATE INDEX "vndb_vns_length_idx" ON "vndb_vns" USING btree ("length_bucket");
--> statement-breakpoint
CREATE INDEX "vndb_vns_adult_idx" ON "vndb_vns" USING btree ("is_adult");
--> statement-breakpoint
CREATE INDEX "vndb_vns_tags_idx" ON "vndb_vns" USING gin ("tags" jsonb_path_ops);
--> statement-breakpoint
CREATE INDEX "vndb_vns_relations_idx" ON "vndb_vns" USING gin ("relations" jsonb_path_ops);
--> statement-breakpoint
CREATE INDEX "media_list_bookmarks_user_idx" ON "media_list_bookmarks" USING btree ("user_id","created_at" DESC NULLS LAST);
--> statement-breakpoint
CREATE INDEX "media_list_comments_list_idx" ON "media_list_comments" USING btree ("list_id","created_at");
--> statement-breakpoint
CREATE UNIQUE INDEX "media_list_items_unique_idx" ON "media_list_items" USING btree ("list_id","media_item_id");
--> statement-breakpoint
CREATE INDEX "media_list_items_position_idx" ON "media_list_items" USING btree ("list_id","position");
--> statement-breakpoint
CREATE INDEX "media_list_items_media_idx" ON "media_list_items" USING btree ("media_item_id");
--> statement-breakpoint
CREATE INDEX "media_lists_explore_idx" ON "media_lists" USING btree ("visibility","hidden","like_count" DESC NULLS LAST);
--> statement-breakpoint
CREATE INDEX "media_lists_user_idx" ON "media_lists" USING btree ("user_id","updated_at" DESC NULLS LAST);
--> statement-breakpoint
CREATE INDEX "media_lists_nsfw_idx" ON "media_lists" USING btree ("is_nsfw");
--> statement-breakpoint
CREATE INDEX "user_saved_filters_user_idx" ON "user_saved_filters" USING btree ("user_id","created_at" DESC NULLS LAST);
--> statement-breakpoint
CREATE UNIQUE INDEX "user_saved_filters_name_idx" ON "user_saved_filters" USING btree ("user_id","name");
--> statement-breakpoint
-- "Show adult covers" becomes the "show" mode.
UPDATE "user" SET "nsfw_mode" = 'show' WHERE "show_adult_covers" = true;
--> statement-breakpoint
-- Until now metadata.adult on a marked cover could only mean "the cover is explicit".
UPDATE "media_items" SET "metadata" = coalesce("metadata", '{}'::jsonb) || '{"explicitCover": true}'::jsonb WHERE "cover_url" LIKE '%#adult';
