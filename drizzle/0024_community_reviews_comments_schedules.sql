ALTER TABLE "user" ADD COLUMN IF NOT EXISTS "srs_nudges_enabled" boolean DEFAULT true NOT NULL;--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "media_reviews" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"media_item_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"body" text NOT NULL,
	"has_spoiler" boolean DEFAULT false NOT NULL,
	"jlpt_level" text,
	"status_tag" text,
	"rating" smallint,
	"hidden" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "post_comments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"post_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"body" text NOT NULL,
	"hidden" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "session_comments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"body" text NOT NULL,
	"hidden" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "club_schedule_weeks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"club_id" uuid NOT NULL,
	"pick_id" uuid,
	"week_number" integer NOT NULL,
	"title" text NOT NULL,
	"target" text NOT NULL,
	"start_date" text,
	"end_date" text,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "club_schedule_checkins" (
	"week_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"completed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "club_schedule_checkins_week_id_user_id_pk" PRIMARY KEY("week_id","user_id")
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "club_schedule_comments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"week_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"body" text NOT NULL,
	"has_spoiler" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
ALTER TABLE "media_reviews" ADD CONSTRAINT "media_reviews_media_item_id_media_items_id_fk" FOREIGN KEY ("media_item_id") REFERENCES "public"."media_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "media_reviews" ADD CONSTRAINT "media_reviews_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "post_comments" ADD CONSTRAINT "post_comments_post_id_posts_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."posts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "post_comments" ADD CONSTRAINT "post_comments_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session_comments" ADD CONSTRAINT "session_comments_session_id_immersion_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."immersion_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session_comments" ADD CONSTRAINT "session_comments_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_schedule_weeks" ADD CONSTRAINT "club_schedule_weeks_club_id_clubs_id_fk" FOREIGN KEY ("club_id") REFERENCES "public"."clubs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_schedule_weeks" ADD CONSTRAINT "club_schedule_weeks_pick_id_club_picks_id_fk" FOREIGN KEY ("pick_id") REFERENCES "public"."club_picks"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_schedule_weeks" ADD CONSTRAINT "club_schedule_weeks_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_schedule_checkins" ADD CONSTRAINT "club_schedule_checkins_week_id_club_schedule_weeks_id_fk" FOREIGN KEY ("week_id") REFERENCES "public"."club_schedule_weeks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_schedule_checkins" ADD CONSTRAINT "club_schedule_checkins_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_schedule_comments" ADD CONSTRAINT "club_schedule_comments_week_id_club_schedule_weeks_id_fk" FOREIGN KEY ("week_id") REFERENCES "public"."club_schedule_weeks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_schedule_comments" ADD CONSTRAINT "club_schedule_comments_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "media_reviews_media_user_idx" ON "media_reviews" USING btree ("media_item_id","user_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "media_reviews_media_created_idx" ON "media_reviews" USING btree ("media_item_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "media_reviews_user_idx" ON "media_reviews" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "post_comments_post_created_idx" ON "post_comments" USING btree ("post_id","created_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "post_comments_user_idx" ON "post_comments" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "session_comments_session_created_idx" ON "session_comments" USING btree ("session_id","created_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "session_comments_user_idx" ON "session_comments" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "club_schedule_weeks_club_idx" ON "club_schedule_weeks" USING btree ("club_id","week_number");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "club_schedule_checkins_user_idx" ON "club_schedule_checkins" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "club_schedule_comments_week_idx" ON "club_schedule_comments" USING btree ("week_id","created_at");