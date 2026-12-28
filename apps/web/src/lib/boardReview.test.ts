import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';
import { START_FEN } from './chess';
import { type BoardGame, subjectFromBoard } from './boardReview';

const ORIGINAL = '[White "PlayerA"]\n[Black "PlayerB"]\n[Result "0-1"]\n\n1. e4 {[%clk 0:03:00]} 1... e5 {[%clk 0:02:59]} 2. Nf3 {[%clk 0:02:58]} 2... Nc6 {[%clk 0:02:57]} 0-1';
const pliesOf = (sans: string[]) => {
  const chess = new Chess();
  return sans.map((san) => {
    const m = chess.move(san);
    return { san: m.san, uci: m.lan };
  });
};
const meta = { white: { name: 'PlayerA', rating: 1500 }, black: { name: 'PlayerB', rating: 1600 }, result: '0-1', url: 'https://lichess.org/AbCd1234', pgn: ORIGINAL, plies: 4 };
const headline = (r: string) => `result ${r}`;

describe('subjectFromBoard', () => {
  it('keeps the original game (clocks, result) when the moves are unchanged', () => {
    const game: BoardGame = { startFen: START_FEN, plies: pliesOf(['e4', 'e5', 'Nf3', 'Nc6']), meta, orientation: 'black' };
    const s = subjectFromBoard(game, headline);
    expect(s.pgn).toBe(ORIGINAL);
    expect(s.clocks).toEqual([180_000, 179_000, 178_000, 177_000]);
    expect(s).toMatchObject({ result: '0-1', headline: 'result 0-1', urlLabel: 'Lichess', orientation: 'black', white: { name: 'PlayerA' } });
  });

  it('reviews the moves on the board when they differ from the game', () => {
    const game: BoardGame = { startFen: START_FEN, plies: pliesOf(['e4', 'e5', 'Bc4']), meta, orientation: 'white' };
    const s = subjectFromBoard(game, headline);
    expect(s.pgn).toContain('2. Bc4');
    expect(s.pgn).toContain('[White "PlayerA"]');
    expect(s).toMatchObject({ result: '*', clocks: null });
  });

  it('works for moves played on an empty board', () => {
    const s = subjectFromBoard({ startFen: START_FEN, plies: pliesOf(['d4', 'd5']), meta: null, orientation: 'white' }, headline);
    expect(s).toMatchObject({ white: { name: 'White' }, black: { name: 'Black' }, url: null, urlLabel: null, result: '*' });
    expect(s.pgn).toContain('1. d4 d5');
  });
});
