// Training: spaced repetition and opening drills. Shared by the API (scheduling) and the web app.

import type { Classification } from './analysis';
import type { Side } from './api';
import type { Score } from './score';

export const TRAINING_KINDS = ['opening', 'trap', 'mistake'] as const;
export type TrainingKind = (typeof TRAINING_KINDS)[number];

/** Decks of the kinds that have only one. */
export const TRAP_DECK = 'traps';
export const MISTAKE_DECK = 'mistakes';

// ---- Spaced repetition (a simple SM-2) ----

export interface CardSchedule {
  intervalDays: number;
  ease: number;
  /** Correct answers in a row. */
  reps: number;
  lapses: number;
  dueAt: Date;
}

export const START_EASE = 2.5;
export const MIN_EASE = 1.3;
/** A card answered wrong comes back in this session, after a few others. */
export const RELEARN_MINUTES = 10;
const DAY_MS = 86_400_000;

/** Next schedule after an answer. `prev` is null for a card seen for the first time. */
export function scheduleReview(prev: Omit<CardSchedule, 'dueAt'> | null, correct: boolean, now: Date): CardSchedule {
  const ease = prev?.ease ?? START_EASE;
  if (!correct) {
    return {
      intervalDays: 0,
      ease: Math.max(MIN_EASE, ease - 0.2),
      reps: 0,
      lapses: (prev?.lapses ?? 0) + 1,
      dueAt: new Date(now.getTime() + RELEARN_MINUTES * 60_000),
    };
  }
  const reps = (prev?.reps ?? 0) + 1;
  const intervalDays = reps === 1 ? 1 : reps === 2 ? 3 : Math.round(Math.max(prev?.intervalDays ?? 3, 1) * ease);
  return { intervalDays, ease, reps, lapses: prev?.lapses ?? 0, dueAt: new Date(now.getTime() + intervalDays * DAY_MS) };
}

/** Known: answered right at least twice in a row. */
export const isLearned = (card: { reps: number }) => card.reps >= 2;

// ---- API shapes ----

export interface TrainingCard {
  kind: TrainingKind;
  deck: string;
  key: string;
  color: Side;
  intervalDays: number;
  ease: number;
  reps: number;
  lapses: number;
  dueAt: string;
  lastResult: boolean | null;
  reviewedAt: string | null;
}

export interface TrainingDeck {
  kind: TrainingKind;
  deck: string;
  color: Side;
  /** Cards seen at least once. */
  cards: number;
  due: number;
  learned: number;
  reviewedAt: string | null;
}

export interface MistakePosition {
  /** `${gameId}:${ply}`: the card key. */
  id: string;
  gameId: string;
  ply: number;
  /** Position before the move. */
  fen: string;
  color: Side;
  played: { uci: string; san: string };
  best: string | null;
  classification: Classification;
  /** Evaluation before the move (White's point of view). */
  scoreBefore: Score;
  opening: string | null;
  playedAt: string;
  opponent: string;
  card: TrainingCard | null;
}

export interface Puzzle {
  id: string;
  /** Position before the opponent's move; moves[0] is that move, then the solution. */
  fen: string;
  moves: string[];
  rating: number;
  themes: string[];
  openingTags: string[];
  gameUrl: string | null;
}

export interface PuzzleOpening {
  tag: string;
  count: number;
}

export interface PuzzleStats {
  rating: number;
  attempts: number;
  solved: number;
  /** Puzzles in the database. */
  available: number;
}

export interface PuzzleAttemptResult {
  rating: number;
  change: number;
  /** False when the puzzle was tried before: only the first try changes the rating. */
  counted: boolean;
}

export const PUZZLE_START_RATING = 1500;

/** Elo update for one puzzle; moves faster while the rating is new. */
export function puzzleRatingChange(rating: number, puzzleRating: number, solved: boolean, attemptsBefore: number): number {
  const k = attemptsBefore < 20 ? 40 : 20;
  const expected = 1 / (1 + 10 ** ((puzzleRating - rating) / 400));
  return Math.round(k * ((solved ? 1 : 0) - expected));
}

/** "Sicilian_Defense_Najdorf_Variation" → "Sicilian Defense Najdorf Variation". */
export const puzzleTagName = (tag: string) => tag.replace(/_/g, ' ');

// ---- Opening drills ----

export interface OpeningLine {
  eco: string;
  name: string;
  /** UCI moves from the start position. */
  moves: string[];
}

export type OpeningLinesData = [eco: string, name: string, moves: string][];

export const parseOpeningLines = (raw: OpeningLinesData): OpeningLine[] =>
  raw.map(([eco, name, moves]) => ({ eco, name, moves: moves ? moves.split(' ') : [] }));

/** "Sicilian Defense: Najdorf Variation, English Attack" → "Sicilian Defense". */
export const openingFamily = (name: string) => name.split(':')[0]!.trim();

/**
 * The deck's name and every variation below it. An opening also takes in the openings named after
 * it, like "King's Gambit Accepted" and "King's Gambit Declined" for "King's Gambit".
 */
export function inDeck(name: string, deck: string): boolean {
  if (name === deck || name.startsWith(`${deck}:`) || name.startsWith(`${deck},`)) return true;
  return !deck.includes(':') && openingFamily(name).startsWith(`${deck} `);
}

const isPrefix = (a: string[], b: string[]) => a.length < b.length && a.every((m, i) => b[i] === m);

/**
 * Lines drilled for a deck: its variations' full lines. A line that only leads into a longer one
 * is left out (training the longer one covers it), and so is a line where `color` has no move.
 */
export function deckLines(all: readonly OpeningLine[], deck: string, color: Side): OpeningLine[] {
  const lines = all.filter((l) => inDeck(l.name, deck));
  const first = color === 'white' ? 0 : 1;
  return lines.filter((l) => l.moves.length > first && !lines.some((o) => isPrefix(l.moves, o.moves)));
}

/**
 * The side that plays the opening. A defense is Black's (Lichess often names it only after
 * White's next move, e.g. the King's Indian after 3.Nc3); otherwise whoever made the last move of
 * its main line, which also gets the variations right (the Alapin Sicilian is White's).
 */
export function defaultDeckColor(all: readonly OpeningLine[], deck: string): Side {
  if (!deck.includes(':') && /Defen[cs]e|Countergambit/.test(deck)) return 'black';
  const lines = all.filter((l) => inDeck(l.name, deck));
  const exact = lines.filter((l) => l.name === deck);
  const main = (exact.length ? exact : lines).sort((a, b) => a.moves.length - b.moves.length)[0];
  return main && main.moves.length % 2 === 0 ? 'black' : 'white';
}

export interface DeckEntry {
  name: string;
  eco: string;
  /** Named lines in the deck (the name itself and its variations). */
  lines: number;
}

/** Every name that can be a deck: each opening and each variation, with its size. */
export function deckCatalog(all: readonly OpeningLine[]): DeckEntry[] {
  const byName = new Map<string, DeckEntry>();
  for (const l of all) {
    const parts = [openingFamily(l.name)];
    const rest = l.name.slice(parts[0]!.length + 1).trim();
    if (rest) {
      // "Family: Variation, Sub, Subsub" → Family, "Family: Variation", "Family: Variation, Sub", ...
      const subs = rest.split(',').map((s) => s.trim());
      for (let i = 1; i <= subs.length; i++) parts.push(`${parts[0]}: ${subs.slice(0, i).join(', ')}`);
    }
    for (const name of parts) {
      const e = byName.get(name);
      if (e) e.lines++;
      else byName.set(name, { name, eco: l.eco, lines: 1 });
    }
  }
  // "King's Gambit" also counts "King's Gambit Accepted" and "... Declined" (see inDeck).
  const families = [...byName.values()].filter((e) => !e.name.includes(':'));
  const own = new Map(families.map((e) => [e.name, e.lines]));
  for (const f of families) {
    for (const [other, n] of own) if (other.startsWith(`${f.name} `)) f.lines += n;
  }
  return [...byName.values()];
}

/** Moves of the deck's lines from a position reached by `played` (to accept other book moves). */
export function bookReplies(lines: readonly OpeningLine[], played: readonly string[]): Set<string> {
  const out = new Set<string>();
  for (const l of lines) {
    if (l.moves.length > played.length && played.every((m, i) => l.moves[i] === m)) out.add(l.moves[played.length]!);
  }
  return out;
}

export const lineKey = (line: OpeningLine) => line.moves.join(' ');

export interface NextLine {
  line: OpeningLine;
  reason: 'due' | 'new' | 'practice';
}

/**
 * The line to drill next: the most overdue card, else a line not seen yet (short lines first, so
 * the main ideas come before the deep variations), else extra practice on the weakest card.
 * `skip` leaves out the line just played, when there is a choice.
 */
export function pickNextLine(
  lines: readonly OpeningLine[],
  cards: ReadonlyMap<string, Pick<TrainingCard, 'dueAt' | 'ease' | 'reps'>>,
  now: Date,
  skip?: string,
): NextLine | null {
  if (!lines.length) return null;
  const pool = lines.length > 1 && skip ? lines.filter((l) => lineKey(l) !== skip) : lines;
  const t = now.getTime();
  let due: { line: OpeningLine; at: number } | null = null;
  for (const line of pool) {
    const c = cards.get(lineKey(line));
    if (!c) continue;
    const at = Date.parse(c.dueAt);
    if (at <= t && (!due || at < due.at)) due = { line, at };
  }
  if (due) return { line: due.line, reason: 'due' };
  const fresh = pool.filter((l) => !cards.has(lineKey(l)));
  if (fresh.length) {
    fresh.sort((a, b) => a.moves.length - b.moves.length || a.name.localeCompare(b.name));
    return { line: fresh[0]!, reason: 'new' };
  }
  const weakest = [...pool].sort((a, b) => {
    const ca = cards.get(lineKey(a))!;
    const cb = cards.get(lineKey(b))!;
    return ca.reps - cb.reps || ca.ease - cb.ease || Date.parse(ca.dueAt) - Date.parse(cb.dueAt);
  })[0]!;
  return { line: weakest, reason: 'practice' };
}
