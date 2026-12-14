ALTER TYPE "public"."media_source" ADD VALUE IF NOT EXISTS 'kakuyomu';--> statement-breakpoint
ALTER TYPE "public"."media_source" ADD VALUE IF NOT EXISTS 'dlsite';--> statement-breakpoint
ALTER TYPE "public"."media_source" ADD VALUE IF NOT EXISTS 'mangadex';--> statement-breakpoint
ALTER TABLE "media_items" ADD COLUMN IF NOT EXISTS "slug" text;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "media_items_slug_idx" ON "media_items" USING btree ("slug") WHERE "slug" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN IF NOT EXISTS "profile_config" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "media_difficulty_comparisons" (
	"user_id" text NOT NULL,
	"item_a_id" uuid NOT NULL,
	"item_b_id" uuid NOT NULL,
	"result" smallint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "media_difficulty_comparisons_user_id_item_a_id_item_b_id_pk" PRIMARY KEY("user_id","item_a_id","item_b_id")
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "media_difficulty_ratings" (
	"media_item_id" uuid PRIMARY KEY NOT NULL,
	"elo" real DEFAULT 1500 NOT NULL,
	"comparisons" integer DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
ALTER TABLE "media_difficulty_comparisons" ADD CONSTRAINT "media_difficulty_comparisons_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "media_difficulty_comparisons" ADD CONSTRAINT "media_difficulty_comparisons_item_a_id_media_items_id_fk" FOREIGN KEY ("item_a_id") REFERENCES "public"."media_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "media_difficulty_comparisons" ADD CONSTRAINT "media_difficulty_comparisons_item_b_id_media_items_id_fk" FOREIGN KEY ("item_b_id") REFERENCES "public"."media_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "media_difficulty_ratings" ADD CONSTRAINT "media_difficulty_ratings_media_item_id_media_items_id_fk" FOREIGN KEY ("media_item_id") REFERENCES "public"."media_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "media_diff_comp_a_idx" ON "media_difficulty_comparisons" USING btree ("item_a_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "media_diff_comp_b_idx" ON "media_difficulty_comparisons" USING btree ("item_b_id");
