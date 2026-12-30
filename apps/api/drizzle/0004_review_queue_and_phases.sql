ALTER TABLE "analysis_moves" ADD COLUMN "phase" text;--> statement-breakpoint
ALTER TABLE "games" ADD COLUMN "review_claimed_until" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "games_rated_played_idx" ON "games" USING btree ("played_at") WHERE "games"."rated";