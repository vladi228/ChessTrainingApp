import { describe, expect, it } from 'vitest';
import lines from './opening-lines';
import {
  bookReplies,
  deckCatalog,
  deckLines,
  defaultDeckColor,
  inDeck,
  lineKey,
  MIN_EASE,
  parseOpeningLines,
  pickNextLine,
  puzzleRatingChange,
  scheduleReview,
} from './training';

const all = parseOpeningLines(lines);
const now = new Date('2026-01-01T12:00:00Z');
const DAY = 86_400_000;

describe('scheduleReview', () => {
  it('grows the interval with right answers: 1, 3, then times the ease', () => {
    let s = scheduleReview(null, true, now);
    expect(s).toMatchObject({ intervalDays: 1, reps: 1, lapses: 0, ease: 2.5 });
    expect(s.dueAt.getTime() - now.getTime()).toBe(DAY);
    s = scheduleReview(s, true, now);
    expect(s.intervalDays).toBe(3);
    s = scheduleReview(s, true, now);
    expect(s.intervalDays).toBe(8);
  });

  it('a wrong answer brings the card back soon, with a lower ease', () => {
    const learned = scheduleReview(scheduleReview(null, true, now), true, now);
    const s = scheduleReview(learned, false, now);
    expect(s).toMatchObject({ intervalDays: 0, reps: 0, lapses: 1, ease: 2.3 });
    expect(s.dueAt.getTime() - now.getTime()).toBe(10 * 60_000);
    let low = s;
    for (let i = 0; i < 10; i++) low = scheduleReview(low, false, now);
    expect(low.ease).toBe(MIN_EASE);
  });
});

describe('opening decks', () => {
  it('has every Lichess line, as legal UCI', () => {
    expect(all.length).toBeGreaterThan(3800);
    expect(all.every((l) => l.moves.every((m) => /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(m)))).toBe(true);
  });

  it('a deck is a name and its variations', () => {
    expect(inDeck('Sicilian Defense: Najdorf Variation, English Attack', 'Sicilian Defense: Najdorf Variation')).toBe(true);
    expect(inDeck('Sicilian Defense: Najdorf Variation', 'Sicilian Defense')).toBe(true);
    expect(inDeck("King's Gambit Accepted: Fischer Defense", "King's Gambit")).toBe(true);
    expect(inDeck('Sicilian Defense: Alapin Variation, Smith-Morra Declined', 'Sicilian Defense: Alapin')).toBe(false);
  });

  it('drills only the deepest lines, and only where the side has a move', () => {
    const najdorf = deckLines(all, 'Sicilian Defense: Najdorf Variation', 'black');
    expect(najdorf.length).toBeGreaterThan(10);
    const keys = najdorf.map(lineKey);
    // The bare Najdorf (5...a6) leads into its sub-variations, so it isn't a line of its own.
    expect(keys).not.toContain('e2e4 c7c5 g1f3 d7d6 d2d4 c5d4 f3d4 g8f6 b1c3 a7a6');
    // Every line reaches the Najdorf (one by another move order: 2...Nf6 and 5...d6).
    expect(najdorf.every((l) => l.moves.includes('a7a6') && l.moves.includes('c5d4'))).toBe(true);
  });

  it('knows which side plays an opening', () => {
    expect(defaultDeckColor(all, 'Italian Game')).toBe('white');
    expect(defaultDeckColor(all, 'Sicilian Defense')).toBe('black');
    expect(defaultDeckColor(all, "Queen's Gambit Declined")).toBe('black');
    expect(defaultDeckColor(all, 'Ruy Lopez')).toBe('white');
    expect(defaultDeckColor(all, "King's Indian Defense")).toBe('black');
    expect(defaultDeckColor(all, 'Sicilian Defense: Alapin Variation')).toBe('white');
    expect(defaultDeckColor(all, 'Ruy Lopez: Berlin Defense')).toBe('black');
    expect(defaultDeckColor(all, 'Englund Gambit')).toBe('black');
    expect(defaultDeckColor(all, "King's Gambit")).toBe('white');
  });

  it('lists openings and variations as decks', () => {
    const cat = deckCatalog(all);
    const sicilian = cat.find((d) => d.name === 'Sicilian Defense')!;
    const najdorf = cat.find((d) => d.name === 'Sicilian Defense: Najdorf Variation')!;
    expect(sicilian.lines).toBeGreaterThan(najdorf.lines);
    expect(cat.find((d) => d.name === 'Sicilian Defense: Najdorf Variation, English Attack')).toBeTruthy();
    const kg = cat.find((d) => d.name === "King's Gambit")!;
    expect(kg.lines).toBe(all.filter((l) => inDeck(l.name, "King's Gambit")).length);
    expect(kg.lines).toBeGreaterThan(30);
  });

  it('finds the other book moves from a position', () => {
    const italian = deckLines(all, 'Italian Game', 'white');
    const replies = bookReplies(italian, ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4']);
    expect(replies).toContain('f8c5');
    expect(replies).toContain('g8f6');
  });
});

describe('pickNextLine', () => {
  const lines = deckLines(all, 'Italian Game', 'white');
  const card = (dueAt: Date, reps = 1, ease = 2.5) => ({ dueAt: dueAt.toISOString(), reps, ease });

  it('takes the most overdue card first', () => {
    const cards = new Map([
      [lineKey(lines[3]!), card(new Date(now.getTime() - DAY))],
      [lineKey(lines[5]!), card(new Date(now.getTime() - 3 * DAY))],
      [lineKey(lines[7]!), card(new Date(now.getTime() + DAY))],
    ]);
    expect(pickNextLine(lines, cards, now)).toEqual({ line: lines[5], reason: 'due' });
  });

  it('then a new line, shortest first', () => {
    const next = pickNextLine(lines, new Map(), now)!;
    expect(next.reason).toBe('new');
    expect(next.line.moves.length).toBe(Math.min(...lines.map((l) => l.moves.length)));
  });

  it('then practice on the weakest card, not the one just played', () => {
    const two = lines.slice(0, 2);
    const cards = new Map([
      [lineKey(two[0]!), card(new Date(now.getTime() + DAY), 0, 2.1)],
      [lineKey(two[1]!), card(new Date(now.getTime() + DAY), 3)],
    ]);
    expect(pickNextLine(two, cards, now)).toEqual({ line: two[0], reason: 'practice' });
    expect(pickNextLine(two, cards, now, lineKey(two[0]!))).toEqual({ line: two[1], reason: 'practice' });
  });
});

describe('puzzleRatingChange', () => {
  it('gains more for a hard puzzle, and moves faster while new', () => {
    expect(puzzleRatingChange(1500, 1500, true, 0)).toBe(20);
    expect(puzzleRatingChange(1500, 1500, false, 0)).toBe(-20);
    expect(puzzleRatingChange(1500, 1900, true, 50)).toBeGreaterThan(puzzleRatingChange(1500, 1100, true, 50));
    expect(puzzleRatingChange(1500, 1500, true, 50)).toBe(10);
  });
});
