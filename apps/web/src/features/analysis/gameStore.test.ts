import { beforeEach, describe, expect, it } from 'vitest';
import { START_FEN } from '../../lib/chess';
import { currentFen, useGame } from './gameStore';

describe('game store', () => {
  beforeEach(() => useGame.getState().reset());

  it('plays legal moves and rejects illegal ones', () => {
    const g = useGame.getState();
    expect(g.play('e2e4')).toBe(true);
    expect(useGame.getState().play('e2e4')).toBe(false);
    expect(useGame.getState().plies.map((p) => p.san)).toEqual(['e4']);
  });

  it('navigates and truncates when a different move is played', () => {
    const g = useGame.getState();
    g.play('e2e4');
    useGame.getState().play('e7e5');
    useGame.getState().play('g1f3');
    useGame.getState().goTo(1);
    expect(currentFen(useGame.getState())).toContain('4P3');
    useGame.getState().play('c7c5');
    expect(useGame.getState().plies.map((p) => p.san)).toEqual(['e4', 'c5']);
  });

  it('keeps the continuation when the same move is replayed', () => {
    const g = useGame.getState();
    g.play('e2e4');
    useGame.getState().play('e7e5');
    useGame.getState().first();
    useGame.getState().play('e2e4');
    expect(useGame.getState().plies).toHaveLength(2);
    expect(useGame.getState().cursor).toBe(1);
  });

  it('loads PGN', () => {
    expect(useGame.getState().loadPgn('1. e4 e5 2. Nf3 Nc6 3. Bb5 a6')).toBe(true);
    const s = useGame.getState();
    expect(s.plies).toHaveLength(6);
    expect(s.startFen).toBe(START_FEN);
    expect(s.cursor).toBe(6);
  });

  it('rejects bad FEN/PGN', () => {
    expect(useGame.getState().loadFen('not a fen')).toBe(false);
    expect(useGame.getState().loadPgn('1. e5 e4')).toBe(false);
  });
});
