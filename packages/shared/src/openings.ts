// Opening names and "book" detection, from the Lichess opening list (data/openings).
// The data (~0.5 MB) lives in a separate module, @chess/shared/openings-data, so the web
// app can load it lazily.

export interface OpeningData {
  names: [eco: string, name: string][];
  /** Position (EPD) → index into names, or -1 for book positions without a name. */
  positions: Record<string, number>;
}

export interface Opening {
  eco: string;
  name: string;
}

/** FEN without the move counters, so the same position always gives the same key. */
export const toEpd = (fen: string) => fen.split(' ').slice(0, 4).join(' ');

export class OpeningBook {
  constructor(private readonly data: OpeningData) {}

  isBook(fen: string): boolean {
    return toEpd(fen) in this.data.positions;
  }

  lookup(fen: string): Opening | null {
    const i = this.data.positions[toEpd(fen)];
    if (i === undefined || i < 0) return null;
    const [eco, name] = this.data.names[i]!;
    return { eco, name };
  }

  /**
   * Walks a game. `fens[0]` is the start position, `fens[i]` the position after ply i.
   * - `book[i]`: ply i is still opening theory (it and every move before it are on a named line)
   * - `openingAt[i]`: the opening name at position i (the last named position reached so far)
   * - `opening`: the game's opening, i.e. the name at the last book position
   */
  classify(fens: string[]): { book: boolean[]; openingAt: (Opening | null)[]; opening: Opening | null } {
    const book: boolean[] = [false];
    const openingAt: (Opening | null)[] = [this.lookup(fens[0] ?? '')];
    let inBook = true;
    let opening: Opening | null = null;
    for (let i = 1; i < fens.length; i++) {
      inBook = inBook && this.isBook(fens[i]!);
      book.push(inBook);
      openingAt.push(this.lookup(fens[i]!) ?? openingAt[i - 1]!);
      if (inBook && openingAt[i]) opening = openingAt[i]!;
    }
    return { book, openingAt, opening };
  }
}
