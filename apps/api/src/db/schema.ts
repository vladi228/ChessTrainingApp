import type { Score } from '@chess/shared';
import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  real,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';

const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();

export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  /** Always lowercase. */
  username: text('username').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  isAdmin: boolean('is_admin').notNull().default(false),
  chesscomUsername: text('chesscom_username'),
  language: text('language', { enum: ['en', 'ru'] }).notNull().default('en'),
  createdAt: createdAt(),
});

export const sessions = pgTable(
  'sessions',
  {
    /** SHA-256 of the cookie token, so a database leak doesn't leak working sessions. */
    id: text('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    userAgent: text('user_agent'),
  },
  (t) => [index('sessions_user_id_idx').on(t.userId)],
);

export const invites = pgTable('invites', {
  id: uuid('id').primaryKey().defaultRandom(),
  code: text('code').notNull().unique(),
  note: text('note'),
  makesAdmin: boolean('makes_admin').notNull().default(false),
  /** Null when created with the CLI. */
  createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  usedBy: uuid('used_by').references(() => users.id, { onDelete: 'set null' }),
  usedAt: timestamp('used_at', { withTimezone: true }),
});

/** Games imported from Chess.com (standard chess only). */
export const games = pgTable(
  'games',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    source: text('source', { enum: ['chesscom'] }).notNull().default('chesscom'),
    /** The game's Chess.com page; unique per user, so importing twice never duplicates. */
    url: text('url').notNull(),
    pgn: text('pgn').notNull(),
    playedAt: timestamp('played_at', { withTimezone: true }).notNull(),
    timeClass: text('time_class', { enum: ['bullet', 'blitz', 'rapid', 'daily'] }).notNull(),
    timeControl: text('time_control').notNull(),
    rated: boolean('rated').notNull(),
    whiteName: text('white_name').notNull(),
    whiteRating: integer('white_rating'),
    blackName: text('black_name').notNull(),
    blackRating: integer('black_rating'),
    myColor: text('my_color', { enum: ['white', 'black'] }).notNull(),
    /** From my point of view. */
    result: text('result', { enum: ['win', 'loss', 'draw'] }).notNull(),
    /** Chess.com's reason code, e.g. resigned, checkmated, timeout, agreed, repetition. */
    resultReason: text('result_reason'),
    plies: integer('plies').notNull(),
    /** Remaining clock time in ms after each ply, from the PGN's [%clk] comments. */
    clocks: integer('clocks').array(),
    eco: text('eco'),
    opening: text('opening'),
    chesscomAccuracyWhite: real('chesscom_accuracy_white'),
    chesscomAccuracyBlack: real('chesscom_accuracy_black'),
    createdAt: createdAt(),
  },
  (t) => [unique('games_user_url_unique').on(t.userId, t.url), index('games_user_played_idx').on(t.userId, t.playedAt)],
);

/** Monthly Chess.com archives already fetched. Past months are complete and never fetched again. */
export const chesscomArchives = pgTable(
  'chesscom_archives',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    url: text('url').notNull(),
    complete: boolean('complete').notNull(),
    fetchedAt: timestamp('fetched_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.url] })],
);

/** One engine review per game (re-analysing replaces it). */
export const gameAnalyses = pgTable('game_analyses', {
  gameId: uuid('game_id')
    .primaryKey()
    .references(() => games.id, { onDelete: 'cascade' }),
  depth: integer('depth').notNull(),
  engine: text('engine').notNull(),
  /** Evaluation of the start position (White POV) and the best move there. */
  startEval: jsonb('start_eval').$type<Score>().notNull(),
  startBest: text('start_best'),
  accuracyWhite: real('accuracy_white').notNull(),
  accuracyBlack: real('accuracy_black').notNull(),
  createdAt: createdAt(),
});

/** Per-move review rows, so profile insights can be plain SQL aggregations. */
export const analysisMoves = pgTable(
  'analysis_moves',
  {
    gameId: uuid('game_id')
      .notNull()
      .references(() => gameAnalyses.gameId, { onDelete: 'cascade' }),
    /** 1-based. */
    ply: integer('ply').notNull(),
    color: text('color', { enum: ['white', 'black'] }).notNull(),
    san: text('san').notNull(),
    uci: text('uci').notNull(),
    /** Evaluation after this move (White POV). */
    evalAfter: jsonb('eval_after').$type<Score>().notNull(),
    /** Best move in the position before this move, and how much the mover lost (win% points). */
    bestBefore: text('best_before'),
    winLoss: real('win_loss').notNull(),
    accuracy: real('accuracy').notNull(),
    classification: text('classification', {
      enum: ['book', 'best', 'excellent', 'good', 'inaccuracy', 'mistake', 'blunder'],
    }).notNull(),
    isBook: boolean('is_book').notNull(),
    clockMs: integer('clock_ms'),
  },
  (t) => [primaryKey({ columns: [t.gameId, t.ply] })],
);

export type User = typeof users.$inferSelect;
export type GameRow = typeof games.$inferSelect;
export type NewGame = typeof games.$inferInsert;
export type InviteRow = typeof invites.$inferSelect;
