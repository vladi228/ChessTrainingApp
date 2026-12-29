import type { Puzzle, PublicUser, TrainingCard } from '@chess/shared';
import type { PuzzleRow, TrainingCardRow, User } from '../db/schema';

export function toPublicUser(u: User): PublicUser {
  return {
    id: u.id,
    username: u.username,
    isAdmin: u.isAdmin,
    chesscomUsername: u.chesscomUsername,
    language: u.language,
    createdAt: u.createdAt.toISOString(),
  };
}

export function toTrainingCard(c: TrainingCardRow): TrainingCard {
  return {
    kind: c.kind,
    deck: c.deck,
    key: c.key,
    color: c.color,
    intervalDays: c.intervalDays,
    ease: c.ease,
    reps: c.reps,
    lapses: c.lapses,
    dueAt: c.dueAt.toISOString(),
    lastResult: c.lastResult,
    reviewedAt: c.reviewedAt?.toISOString() ?? null,
  };
}

export function toPuzzle(p: PuzzleRow): Puzzle {
  return {
    id: p.id,
    fen: p.fen,
    moves: p.moves.split(' '),
    rating: p.rating,
    themes: p.themes,
    openingTags: p.openingTags,
    gameUrl: p.gameUrl,
  };
}
