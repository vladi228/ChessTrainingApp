// Stats over all of a user's games (GET /api/stats), and what to work on, from them.

import type { Side, TimeClass } from './api';

/** GET /api/games/review-status. */
export interface ReviewStatus {
  /** The user's rated games, those reviewed, and those still to review. */
  rated: number;
  reviewed: number;
  pending: number;
  /**
   * The server's background review: whether the server has one (`available`), whether it reviews
   * this user's games (`enabled`: an admin turns it on per user), and whether it's on one of them now.
   */
  server: { available: boolean; enabled: boolean; reviewingYours: boolean; progress: { done: number; total: number } | null };
}

export const PHASES = ['opening', 'middlegame', 'endgame'] as const;
export type Phase = (typeof PHASES)[number];

/**
 * The phase a move is played in, from the position before it (as Lichess divides games):
 * endgame with at most 6 pieces (queens, rooks, bishops, knights) left, middlegame with at most
 * 10, or once either side's back rank has fewer than 4 pieces on it, or after move 15.
 */
export function movePhase(fen: string, ply: number): Phase {
  const rows = fen.split(' ')[0]!.split('/');
  let pieces = 0;
  for (const ch of rows.join('')) if ('nbrqNBRQ'.includes(ch)) pieces++;
  if (pieces <= 6) return 'endgame';
  const backRank = (row: string, upper: boolean) => [...row].filter((c) => /[a-z]/i.test(c) && (c === c.toUpperCase()) === upper).length;
  const sparse = backRank(rows[7]!, true) < 4 || backRank(rows[0]!, false) < 4;
  return pieces <= 10 || sparse || ply > 30 ? 'middlegame' : 'opening';
}

/** Base time of a time control in seconds ("180+2" → 180), or null (daily games). */
export function baseSeconds(timeControl: string): number | null {
  if (timeControl.includes('/')) return null;
  const base = Number(timeControl.split('+')[0]);
  return Number.isFinite(base) && base > 0 ? base : null;
}

/** "Under time pressure": less than 15% of the base time left, and never more than 30 seconds. */
export function pressureThresholdMs(timeControl: string): number | null {
  const base = baseSeconds(timeControl);
  return base === null ? null : Math.min(30_000, base * 150);
}

export const STATS_PERIODS = ['3m', '1y', 'all'] as const;
export type StatsPeriod = (typeof STATS_PERIODS)[number];

export interface WDL {
  win: number;
  draw: number;
  loss: number;
}

/** The user's own moves outside the opening book. */
export interface MoveStats {
  moves: number;
  accuracy: number | null;
  inaccuracies: number;
  mistakes: number;
  blunders: number;
}

export interface MissedWin {
  id: string;
  playedAt: string;
  opponent: string;
  opponentRating: number | null;
  result: 'draw' | 'loss';
  /** Best evaluation reached, from the user's side (centipawns; 10000 = a forced mate). */
  best: number;
}

/** Rated games only. Engine figures come from the reviewed ones. */
export interface Stats {
  games: number;
  reviewed: number;
  results: Record<Side, WDL>;
  /** Average game accuracy. */
  accuracy: number | null;
  /** Per reviewed game. */
  perGame: { inaccuracies: number; mistakes: number; blunders: number } | null;
  byTimeClass: { timeClass: TimeClass; games: number; reviewed: number; results: WDL; accuracy: number | null; blundersPerGame: number | null }[];
  /** Average accuracy per week (period 3m) or month, oldest first; `start` is the bucket's first day. */
  accuracyHistory: { start: string; games: number; accuracy: number }[];
  bucket: 'week' | 'month';
  /** Rating after the last game of each day, per time class. */
  ratingHistory: { timeClass: TimeClass; points: { date: string; rating: number }[] }[];
  phases: (MoveStats & { phase: Phase })[];
  /** Moves with a clock (not daily games): plenty of time left, or under time pressure. */
  pressure: { normal: MoveStats; pressure: MoveStats } | null;
  endings: { result: 'win' | 'draw' | 'loss'; reason: string; count: number }[];
  /** Reviewed games where the user was clearly winning (+3 or better) at some point. */
  advantage: { games: number; won: number; missed: MissedWin[]; missedCount: number };
  /** Per opening (its family name) and side, most played first. */
  openings: { name: string; color: Side; games: number; results: WDL; reviewed: number; accuracy: number | null }[];
}

export const wdlScore = (r: WDL) => {
  const n = r.win + r.draw + r.loss;
  return n ? (r.win + r.draw / 2) / n : null;
};

const rate = (m: MoveStats, kind: 'blunders' | 'mistakes') => (m.moves ? m[kind] / m.moves : 0);

export type Advice =
  | { kind: 'phase'; phase: Phase; accuracy: number; best: Phase; bestAccuracy: number }
  | { kind: 'pressure'; times: number; pressureRate: number; normalRate: number }
  | { kind: 'timeouts'; share: number; count: number }
  | { kind: 'opening'; name: string; color: Side; score: number; games: number }
  | { kind: 'missedWins'; count: number; games: number }
  | { kind: 'blunders'; perGame: number };

/**
 * The biggest weaknesses the stats show, most important first (at most `max`). Each needs
 * enough games or moves to mean something.
 */
export function workOn(s: Stats, max = 3): Advice[] {
  const out: { advice: Advice; weight: number }[] = [];

  // A phase clearly weaker than the best one.
  const phases = s.phases.filter((p) => p.moves >= 100 && p.accuracy !== null);
  if (phases.length >= 2) {
    const sorted = [...phases].sort((a, b) => a.accuracy! - b.accuracy!);
    const worst = sorted[0]!;
    const best = sorted.at(-1)!;
    const gap = best.accuracy! - worst.accuracy!;
    if (gap >= 5) out.push({ advice: { kind: 'phase', phase: worst.phase, accuracy: worst.accuracy!, best: best.phase, bestAccuracy: best.accuracy! }, weight: gap / 5 });
  }

  // Blunders under time pressure.
  if (s.pressure && s.pressure.pressure.moves >= 50 && s.pressure.normal.moves >= 200) {
    const p = rate(s.pressure.pressure, 'blunders');
    const n = rate(s.pressure.normal, 'blunders');
    const times = n > 0 ? p / n : p > 0 ? 10 : 0;
    if (times >= 2 && p >= 0.02) out.push({ advice: { kind: 'pressure', times, pressureRate: p, normalRate: n }, weight: times / 1.5 });
  }

  // Losing on time.
  const losses = s.endings.filter((e) => e.result === 'loss');
  const lost = losses.reduce((n, e) => n + e.count, 0);
  const timeouts = losses.filter((e) => e.reason === 'timeout').reduce((n, e) => n + e.count, 0);
  if (lost >= 10 && timeouts / lost >= 0.2) out.push({ advice: { kind: 'timeouts', share: timeouts / lost, count: timeouts }, weight: (timeouts / lost) * 6 });

  // The opening with the worst score (enough games, clearly below 50%).
  const weak = s.openings
    .filter((o) => o.games >= 8)
    .map((o) => ({ o, score: wdlScore(o.results)! }))
    .filter((x) => x.score <= 0.4)
    .sort((a, b) => a.score - b.score || b.o.games - a.o.games)[0];
  if (weak) out.push({ advice: { kind: 'opening', name: weak.o.name, color: weak.o.color, score: weak.score, games: weak.o.games }, weight: (0.5 - weak.score) * 10 + weak.o.games / 50 });

  // Winning positions that weren't won.
  if (s.advantage.games >= 5 && s.advantage.missedCount >= 3) {
    const share = s.advantage.missedCount / s.advantage.games;
    if (share >= 0.15) out.push({ advice: { kind: 'missedWins', count: s.advantage.missedCount, games: s.advantage.games }, weight: share * 8 });
  }

  // Blunders in general.
  if (s.perGame && s.reviewed >= 10 && s.perGame.blunders >= 0.8) out.push({ advice: { kind: 'blunders', perGame: s.perGame.blunders }, weight: s.perGame.blunders * 1.5 });

  return out
    .sort((a, b) => b.weight - a.weight)
    .slice(0, max)
    .map((x) => x.advice);
}
