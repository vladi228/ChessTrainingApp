import { describe, expect, it } from 'vitest';
import openingLinesData from './opening-lines.json';
import {
  bookMoves,
  deckPuzzleTags,
  deckStart,
  deckTraps,
  deckVariations,
  OPENING_IDEAS,
  openingIdeas,
  positionName,
  puzzleTagOf,
} from './openingIdeas';
import { deckCatalog, type OpeningLinesData, parseOpeningLines } from './training';

const lines = parseOpeningLines(openingLinesData as OpeningLinesData);
const catalog = deckCatalog(lines);
const names = new Set(catalog.map((d) => d.name));

describe('opening ideas', () => {
  it('exist for real openings, in both languages', () => {
    for (const [name, ideas] of Object.entries(OPENING_IDEAS)) {
      expect(names.has(name), name).toBe(true);
      expect(ideas.en.length).toBe(ideas.ru.length);
    }
  });

  it('come from the opening for its variations', () => {
    expect(openingIdeas('Sicilian Defense: Najdorf Variation', 'en')?.from).toBe('Sicilian Defense');
    expect(openingIdeas("King's Gambit Accepted: Bishop's Gambit", 'ru')?.from).toBe("King's Gambit");
    expect(openingIdeas('Bongcloud Attack', 'en')).toBeNull();
  });
});

describe('opening page helpers', () => {
  it('starts a deck at its named position', () => {
    expect(deckStart(lines, 'Sicilian Defense')).toEqual(['e2e4', 'c7c5']);
    expect(deckStart(lines, 'Italian Game').join(' ')).toBe('e2e4 e7e5 g1f3 b8c6 f1c4');
  });

  it('lists variations one level down', () => {
    const v = deckVariations(catalog, 'Sicilian Defense').map((d) => d.name);
    expect(v).toContain('Sicilian Defense: Najdorf Variation');
    expect(v.some((n) => n.includes(','))).toBe(false);
    const najdorf = deckVariations(catalog, 'Sicilian Defense: Najdorf Variation').map((d) => d.name);
    expect(najdorf).toContain('Sicilian Defense: Najdorf Variation, English Attack');
    const kg = deckVariations(catalog, "King's Gambit").map((d) => d.name);
    expect(kg).toContain("King's Gambit Accepted");
    expect(kg.some((n) => n.startsWith("King's Gambit Accepted:"))).toBe(false);
  });

  it('finds the traps of an opening', () => {
    const ids = (deck: string) => deckTraps(lines, deck).map((t) => t.id);
    expect(ids('Sicilian Defense')).toContain('siberian-trap');
    expect(ids("Queen's Gambit Declined")).toContain('elephant-trap');
    expect(ids('Ruy Lopez')).toContain('noahs-ark');
    expect(ids('Sicilian Defense')).not.toContain('noahs-ark');
  });

  it('names book moves and positions', () => {
    const moves = bookMoves(lines, ['e2e4'], 'Sicilian Defense');
    expect(moves[0]).toMatchObject({ uci: 'c7c5', inDeck: true, name: 'Sicilian Defense' });
    expect(moves.some((m) => m.uci === 'e7e5' && !m.inDeck)).toBe(true);
    expect(positionName(lines, ['e2e4', 'c7c5', 'a2a3'])?.name).toMatch(/^Sicilian Defense/);
  });

  it('makes Lichess puzzle tags', () => {
    expect(puzzleTagOf("King's Gambit Accepted")).toBe('Kings_Gambit_Accepted');
    expect(puzzleTagOf('Grünfeld Defense: Exchange Variation')).toBe('Grunfeld_Defense_Exchange_Variation');
    expect(puzzleTagOf('Caro-Kann Defense')).toBe('Caro-Kann_Defense');
    expect(deckPuzzleTags('Sicilian Defense: Najdorf Variation, English Attack')).toEqual({
      family: 'Sicilian_Defense',
      opening: 'Sicilian_Defense_Najdorf_Variation',
    });
  });
});
