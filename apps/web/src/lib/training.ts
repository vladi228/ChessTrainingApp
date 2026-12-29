import {
  deckCatalog,
  type DeckEntry,
  type MistakePosition,
  type OpeningLine,
  parseOpeningLines,
  type Puzzle,
  type PuzzleAttemptResult,
  type PuzzleOpening,
  type PuzzleStats,
  type Side,
  type TrainingCard,
  type TrainingDeck,
  type TrainingKind,
} from '@chess/shared';
import { useEffect, useState } from 'react';
import { api } from './api';

// ---- API ----

export const fetchDecks = () => api<{ decks: TrainingDeck[] }>('/training/decks').then((r) => r.decks);

export function fetchCards(kind: TrainingKind, deck: string, color?: Side) {
  const q = new URLSearchParams({ kind, deck, ...(color ? { color } : {}) });
  return api<{ cards: TrainingCard[] }>(`/training/cards?${q}`).then((r) => r.cards);
}

export function saveResult(card: { kind: TrainingKind; deck: string; key: string; color: Side }, correct: boolean) {
  return api<{ card: TrainingCard }>('/training/result', { method: 'POST', body: { ...card, correct } }).then((r) => r.card);
}

export function resetDeck(kind: TrainingKind, deck: string, color?: Side) {
  const q = new URLSearchParams({ kind, deck, ...(color ? { color } : {}) });
  return api<void>(`/training/cards?${q}`, { method: 'DELETE' });
}

export const fetchMistakes = () => api<{ mistakes: MistakePosition[] }>('/training/mistakes').then((r) => r.mistakes);

export const fetchPuzzleStats = () => api<PuzzleStats>('/puzzles/stats');

export function fetchPuzzleOpenings(family?: string) {
  return api<{ openings: PuzzleOpening[] }>(`/puzzles/openings${family ? `?family=${encodeURIComponent(family)}` : ''}`).then((r) => r.openings);
}

export function fetchNextPuzzle(opening?: string) {
  return api<{ puzzle: Puzzle }>(`/puzzles/next${opening ? `?opening=${encodeURIComponent(opening)}` : ''}`).then((r) => r.puzzle);
}

export function savePuzzleAttempt(id: string, solved: boolean) {
  return api<PuzzleAttemptResult>(`/puzzles/${id}/attempt`, { method: 'POST', body: { solved } });
}

/** Card lookup key used by the trainers. */
export const cardMap = (cards: TrainingCard[]) => new Map(cards.map((c) => [c.key, c]));

// ---- Opening lines (~0.4 MB, loaded when a trainer needs them) ----

export interface OpeningLines {
  lines: OpeningLine[];
  catalog: DeckEntry[];
}

let loading: Promise<OpeningLines> | null = null;

export function loadOpeningLines(): Promise<OpeningLines> {
  loading ??= import('@chess/shared/opening-lines').then((m) => {
    const lines = parseOpeningLines(m.default);
    return { lines, catalog: deckCatalog(lines) };
  });
  return loading;
}

export function useOpeningLines(): OpeningLines | null {
  const [data, setData] = useState<OpeningLines | null>(null);
  useEffect(() => {
    let alive = true;
    void loadOpeningLines().then((d) => alive && setData(d));
    return () => {
      alive = false;
    };
  }, []);
  return data;
}
