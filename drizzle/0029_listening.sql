CREATE TABLE "listening_samples" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_id" uuid NOT NULL,
	"media_item_id" uuid,
	"data" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "title_vocabulary" (
	"media_item_id" uuid PRIMARY KEY NOT NULL,
	"words" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "vocabulary_lists" (
	"user_id" text PRIMARY KEY NOT NULL,
	"known" jsonb NOT NULL,
	"studying" jsonb NOT NULL
);
--> statement-breakpoint
ALTER TABLE "listening_samples" ADD CONSTRAINT "listening_samples_session_id_immersion_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."immersion_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "listening_samples" ADD CONSTRAINT "listening_samples_media_item_id_media_items_id_fk" FOREIGN KEY ("media_item_id") REFERENCES "public"."media_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "title_vocabulary" ADD CONSTRAINT "title_vocabulary_media_item_id_media_items_id_fk" FOREIGN KEY ("media_item_id") REFERENCES "public"."media_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vocabulary_lists" ADD CONSTRAINT "vocabulary_lists_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "listening_session_idx" ON "listening_samples" USING btree ("session_id");