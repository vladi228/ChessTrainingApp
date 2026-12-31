ALTER TABLE "users" ADD COLUMN "server_review" boolean DEFAULT false NOT NULL;--> statement-breakpoint
-- Admins have it on from the start; others get it when an admin turns it on.
UPDATE "users" SET "server_review" = true WHERE "is_admin";
