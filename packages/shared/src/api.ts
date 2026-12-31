// Types and limits shared by the API and the web app.

export const USERNAME_MIN = 3;
export const USERNAME_MAX = 24;
/** Lowercase letters, digits, "_" and "-". Usernames are stored lowercase. */
export const USERNAME_PATTERN = /^[a-z0-9_-]+$/;
export const PASSWORD_MIN = 10;
export const PASSWORD_MAX = 200;
export const CHESSCOM_USERNAME_PATTERN = /^[A-Za-z0-9_-]{3,25}$/;

export const LANGUAGES = ['en', 'ru'] as const;
export type Language = (typeof LANGUAGES)[number];

export interface PublicUser {
  id: string;
  username: string;
  isAdmin: boolean;
  chesscomUsername: string | null;
  language: Language;
  createdAt: string;
}

export interface Invite {
  id: string;
  code: string;
  note: string | null;
  makesAdmin: boolean;
  createdAt: string;
  expiresAt: string;
  usedAt: string | null;
  usedBy: string | null;
}

export interface AdminUser {
  id: string;
  username: string;
  isAdmin: boolean;
  chesscomUsername: string | null;
  /** The server reviews all of this user's rated games in the background. */
  serverReview: boolean;
  createdAt: string;
}

/** POST /api/games/lookup: which of these Chess.com game links are imported games of mine. */
export interface GameLookup {
  url: string;
  id: string;
  reviewed: boolean;
}

/** Machine-readable error codes; the web app translates them. */
export type ApiErrorCode =
  | 'invalid_input'
  | 'invalid_credentials'
  | 'invalid_invite'
  | 'username_taken'
  | 'wrong_password'
  | 'unauthorized'
  | 'forbidden'
  | 'not_found'
  | 'rate_limited'
  | 'bad_origin'
  | 'upstream_unavailable'
  | 'not_configured'
  | 'busy'
  | 'internal';

export interface ApiErrorBody {
  error: ApiErrorCode;
}

// ---- Games -----------------------------------------------------------------

export type TimeClass = 'bullet' | 'blitz' | 'rapid' | 'daily';
export type GameResult = 'win' | 'loss' | 'draw';
export type Side = 'white' | 'black';

export interface ImportStatus {
  state: 'idle' | 'running' | 'done' | 'error';
  /** Months to fetch in the current/last run (past months already fetched are skipped). */
  monthsTotal: number;
  monthsDone: number;
  /** New games saved in the current/last run. */
  imported: number;
  error: 'no_chesscom_username' | 'chesscom_user_not_found' | 'chesscom_unavailable' | null;
  /** When games were last fetched from Chess.com (any run, persisted). */
  lastImportAt: string | null;
  totalGames: number;
  /** New games are fetched by themselves every this many minutes (null: only with the button). */
  autoImportMinutes: number | null;
}

export interface GamePlayer {
  name: string;
  rating: number | null;
}

export interface GameSummary {
  id: string;
  url: string;
  playedAt: string;
  timeClass: TimeClass;
  timeControl: string;
  rated: boolean;
  white: GamePlayer;
  black: GamePlayer;
  myColor: Side;
  result: GameResult;
  resultReason: string | null;
  plies: number;
  eco: string | null;
  opening: string | null;
  /** Our engine review, if the game has been analysed. */
  accuracy: { white: number; black: number } | null;
  chesscomAccuracy: { white: number; black: number } | null;
}

export interface GameDetail extends GameSummary {
  pgn: string;
  /** Remaining clock time (ms) after each ply, or null if the PGN has no clock data. */
  clocks: number[] | null;
}

export interface AnalysisMove {
  ply: number;
  san: string;
  uci: string;
  color: Side;
  evalAfter: import('./score').Score;
  bestBefore: string | null;
  winLoss: number;
  accuracy: number;
  classification: import('./analysis').Classification;
  isBook: boolean;
}

export interface GameAnalysis {
  depth: number;
  engine: string;
  createdAt: string;
  startEval: import('./score').Score;
  startBest: string | null;
  accuracy: { white: number; black: number };
  moves: AnalysisMove[];
}

export interface GamesPage {
  games: GameSummary[];
  total: number;
  page: number;
  pageSize: number;
}

// ---- Opening explorer ---------------------------------------------------------

export const EXPLORER_SPEEDS = ['ultraBullet', 'bullet', 'blitz', 'rapid', 'classical', 'correspondence'] as const;
export const EXPLORER_RATINGS = [0, 1000, 1200, 1400, 1600, 1800, 2000, 2200, 2500] as const;

export interface ExplorerMove {
  uci: string;
  san: string;
  averageRating?: number;
  white: number;
  draws: number;
  black: number;
}

/** Response of the Lichess opening explorer (masters or lichess database), fields we use. */
export interface ExplorerResult {
  white: number;
  draws: number;
  black: number;
  moves: ExplorerMove[];
  opening?: { eco: string; name: string } | null;
}
