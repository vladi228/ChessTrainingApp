import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';
import { OpeningBook, toEpd } from './openings';
import data from './openings-data';

const book = new OpeningBook(data);

function fensOf(sans: string[]) {
  const chess = new Chess();
  return [chess.fen(), ...sans.map((s) => (chess.move(s), chess.fen()))];
}

describe('OpeningBook', () => {
  it('names positions', () => {
    const fens = fensOf(['e4', 'c5', 'Nf3', 'd6', 'd4', 'cxd4', 'Nxd4', 'Nf6', 'Nc3', 'a6']);
    expect(book.lookup(fens.at(-1)!)).toEqual({ eco: 'B90', name: 'Sicilian Defense: Najdorf Variation' });
  });

  it('follows a game in and out of book', () => {
    const fens = fensOf(['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6', 'Kf1', 'Nf6']);
    const result = book.classify(fens);
    expect(result.book.slice(1, 7)).toEqual([true, true, true, true, true, true]);
    expect(result.book[7]).toBe(false);
    expect(result.book[8]).toBe(false); // stays out once out
    expect(result.opening?.name).toMatch(/^Ruy Lopez/);
    expect(result.openingAt[8]).toEqual(result.opening); // name carries forward
  });

  it('finds transpositions', () => {
    const a = fensOf(['d4', 'Nf6', 'c4', 'e6']).at(-1)!;
    const b = fensOf(['c4', 'e6', 'd4', 'Nf6']).at(-1)!;
    expect(toEpd(a)).toBe(toEpd(b));
    expect(book.lookup(a)).toEqual(book.lookup(b));
  });
});
