CREATE TABLE "analysis_moves" (
	"game_id" uuid NOT NULL,
	"ply" integer NOT NULL,
	"color" text NOT NULL,
	"san" text NOT NULL,
	"uci" text NOT NULL,
	"eval_after" jsonb NOT NULL,
	"best_before" text,
	"win_loss" real NOT NULL,
	"accuracy" real NOT NULL,
	"classification" text NOT NULL,
	"is_book" boolean NOT NULL,
	"clock_ms" integer,
	CONSTRAINT "analysis_moves_game_id_ply_pk" PRIMARY KEY("game_id","ply")
);
--> statement-breakpoint
CREATE TABLE "chesscom_archives" (
	"user_id" uuid NOT NULL,
	"url" text NOT NULL,
	"complete" boolean NOT NULL,
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chesscom_archives_user_id_url_pk" PRIMARY KEY("user_id","url")
);
--> statement-breakpoint
CREATE TABLE "game_analyses" (
	"game_id" uuid PRIMARY KEY NOT NULL,
	"depth" integer NOT NULL,
	"engine" text NOT NULL,
	"start_eval" jsonb NOT NULL,
	"start_best" text,
	"accuracy_white" real NOT NULL,
	"accuracy_black" real NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "games" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"source" text DEFAULT 'chesscom' NOT NULL,
	"url" text NOT NULL,
	"pgn" text NOT NULL,
	"played_at" timestamp with time zone NOT NULL,
	"time_class" text NOT NULL,
	"time_control" text NOT NULL,
	"rated" boolean NOT NULL,
	"white_name" text NOT NULL,
	"white_rating" integer,
	"black_name" text NOT NULL,
	"black_rating" integer,
	"my_color" text NOT NULL,
	"result" text NOT NULL,
	"result_reason" text,
	"plies" integer NOT NULL,
	"clocks" integer[],
	"eco" text,
	"opening" text,
	"chesscom_accuracy_white" real,
	"chesscom_accuracy_black" real,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "games_user_url_unique" UNIQUE("user_id","url")
);
--> statement-breakpoint
ALTER TABLE "analysis_moves" ADD CONSTRAINT "analysis_moves_game_id_game_analyses_game_id_fk" FOREIGN KEY ("game_id") REFERENCES "public"."game_analyses"("game_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chesscom_archives" ADD CONSTRAINT "chesscom_archives_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "game_analyses" ADD CONSTRAINT "game_analyses_game_id_games_id_fk" FOREIGN KEY ("game_id") REFERENCES "public"."games"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "games" ADD CONSTRAINT "games_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "games_user_played_idx" ON "games" USING btree ("user_id","played_at");