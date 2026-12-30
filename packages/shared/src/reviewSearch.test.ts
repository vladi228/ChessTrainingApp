import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';
import type { EngineResult } from './engine';
import { type ReviewSearcher, SearcherGone, searchGame } from './reviewSearch';

const game = () => {
  const chess = new Chess();
  for (const san of ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nd4', 'Nxe5', 'Qg5']) chess.move(san);
  const h = chess.history({ verbose: true });
  return { fens: [h[0]!.before, ...h.map((m) => m.after)], moves: h.map((m) => m.lan) };
};

/** A cancel signal (this package has no DOM or Node types). */
const cancel = () => {
  const signal = {
    aborted: false,
    throwIfAborted() {
      if (signal.aborted) throw new Error('cancelled');
    },
  };
  return signal;
};

const ok = (value: number, best: string | null, depth = 14): EngineResult => ({ score: { type: 'cp', value }, best, second: null, depth });

describe('searchGame', () => {
  it('searches every position on all searchers, then takes a second look at big drops', async () => {
    const { fens, moves } = game();
    const seen: { fen: string; depth: number; who: string }[] = [];
    const make = (who: string, server = false): ReviewSearcher => ({
      server,
      search: async (fen, limits) => {
        seen.push({ fen, depth: limits.depth, who });
        const i = fens.indexOf(fen);
        // After 4.Nxe5?? (position 7) White drops: a second, deeper look finds it's worse still.
        if (i === 7) return ok(limits.depth > 14 ? -400 : -200, 'd8g5', limits.depth);
        return ok(30, moves[i] ?? null, limits.depth);
      },
    });
    const progress = { done: 0, more: 0 };
    const result = await searchGame({
      fens,
      moves,
      book: fens.map((_, i) => i < 3),
      depth: 14,
      searchers: [make('a'), make('b', true)],
      refuter: make('a'),
      signal: cancel(),
      onProgress: (e) => {
        progress.done += e.done ?? 0;
        progress.more += e.more ?? 0;
      },
    });
    expect(result.evals).toHaveLength(fens.length);
    expect(new Set(seen.map((s) => s.who))).toEqual(new Set(['a', 'b']));
    expect(result.serverCount).toBeGreaterThan(0);
    // Book positions with a book move next were searched briefly.
    expect(seen.find((s) => s.fen === fens[0])!.depth).toBe(12);
    expect(seen.filter((s) => s.fen === fens[7]).map((s) => s.depth)).toEqual(expect.arrayContaining([14, 16])); // first look, then deeper
    expect(result.evals[7]!.score).toEqual({ type: 'cp', value: -400 });
    expect(progress.done).toBe(fens.length + progress.more);
  });

  it('carries on without a searcher that is gone, and fails if none is left', async () => {
    const { fens, moves } = game();
    const good: ReviewSearcher = { search: async (fen) => ok(10, moves[fens.indexOf(fen)] ?? null) };
    const gone: ReviewSearcher = {
      search: async () => {
        throw new SearcherGone('down');
      },
    };
    const args = { fens, moves, book: [], depth: 12, signal: cancel() };
    const result = await searchGame({ ...args, searchers: [gone, good], refuter: good });
    expect(result.evals.every((e) => e !== undefined)).toBe(true);
    await expect(searchGame({ ...args, searchers: [{ ...gone }], refuter: good })).rejects.toBeInstanceOf(SearcherGone);
  });

  it('stops when cancelled', async () => {
    const { fens, moves } = game();
    const signal = cancel();
    const searcher: ReviewSearcher = {
      search: async (fen) => {
        signal.aborted = true;
        return ok(10, moves[fens.indexOf(fen)] ?? null);
      },
    };
    await expect(searchGame({ fens, moves, book: [], depth: 12, searchers: [searcher], refuter: searcher, signal })).rejects.toThrow();
  });
});
