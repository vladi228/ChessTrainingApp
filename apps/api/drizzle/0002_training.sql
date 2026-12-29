CREATE TABLE "puzzle_attempts" (
	"user_id" uuid NOT NULL,
	"puzzle_id" text NOT NULL,
	"solved" boolean NOT NULL,
	"rating_change" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "puzzle_attempts_user_id_puzzle_id_pk" PRIMARY KEY("user_id","puzzle_id")
);
--> statement-breakpoint
CREATE TABLE "puzzles" (
	"id" text PRIMARY KEY NOT NULL,
	"fen" text NOT NULL,
	"moves" text NOT NULL,
	"rating" integer NOT NULL,
	"rating_deviation" integer NOT NULL,
	"popularity" integer NOT NULL,
	"plays" integer NOT NULL,
	"themes" text[] NOT NULL,
	"opening_tags" text[] NOT NULL,
	"family" text NOT NULL,
	"game_url" text
);
--> statement-breakpoint
CREATE TABLE "training_cards" (
	"user_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"deck" text NOT NULL,
	"key" text NOT NULL,
	"color" text NOT NULL,
	"interval_days" real NOT NULL,
	"ease" real NOT NULL,
	"reps" integer NOT NULL,
	"lapses" integer NOT NULL,
	"due_at" timestamp with time zone NOT NULL,
	"last_result" boolean,
	"reviewed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "training_cards_user_id_kind_key_color_pk" PRIMARY KEY("user_id","kind","key","color")
);
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "puzzle_rating" integer DEFAULT 1500 NOT NULL;--> statement-breakpoint
ALTER TABLE "puzzle_attempts" ADD CONSTRAINT "puzzle_attempts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "puzzle_attempts" ADD CONSTRAINT "puzzle_attempts_puzzle_id_puzzles_id_fk" FOREIGN KEY ("puzzle_id") REFERENCES "public"."puzzles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_cards" ADD CONSTRAINT "training_cards_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "puzzles_family_rating_idx" ON "puzzles" USING btree ("family","rating");--> statement-breakpoint
CREATE INDEX "puzzles_rating_idx" ON "puzzles" USING btree ("rating");--> statement-breakpoint
CREATE INDEX "puzzles_opening_tags_idx" ON "puzzles" USING gin ("opening_tags");--> statement-breakpoint
CREATE INDEX "training_cards_deck_idx" ON "training_cards" USING btree ("user_id","kind","deck");