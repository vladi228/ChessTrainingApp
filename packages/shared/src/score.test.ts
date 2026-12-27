import { describe, expect, it } from 'vitest';
import { formatScore, moveAccuracy, toWhitePov, winPercent } from './score';

describe('winPercent', () => {
  it('is 50 at equality', () => expect(winPercent({ type: 'cp', value: 0 })).toBeCloseTo(50));
  it('is symmetric', () => {
    const a = winPercent({ type: 'cp', value: 150 });
    const b = winPercent({ type: 'cp', value: -150 });
    expect(a + b).toBeCloseTo(100);
  });
  it('grows with the advantage', () => {
    expect(winPercent({ type: 'cp', value: 300 })).toBeGreaterThan(winPercent({ type: 'cp', value: 100 }));
  });
  it('treats mate like ±1000 cp', () => {
    expect(winPercent({ type: 'mate', value: 3 })).toBeCloseTo(winPercent({ type: 'cp', value: 1000 }));
    expect(winPercent({ type: 'mate', value: -2 })).toBeCloseTo(winPercent({ type: 'cp', value: -1000 }));
    expect(winPercent({ type: 'mate', value: 3 })).toBeGreaterThan(97);
  });
});

describe('moveAccuracy', () => {
  it('is 100 when nothing is lost', () => expect(moveAccuracy(60, 60)).toBe(100));
  it('matches Lichess for a 10% drop', () => expect(moveAccuracy(60, 50)).toBeCloseTo(64.6, 1));
  it('never exceeds 100 when the position improves', () => expect(moveAccuracy(40, 70)).toBeLessThanOrEqual(100));
  it('is low for a big drop', () => expect(moveAccuracy(80, 20)).toBeLessThan(10));
});

describe('toWhitePov', () => {
  it('keeps white-to-move scores', () => expect(toWhitePov({ type: 'cp', value: 40 }, 'w')).toEqual({ type: 'cp', value: 40 }));
  it('flips black-to-move scores', () => expect(toWhitePov({ type: 'mate', value: 2 }, 'b')).toEqual({ type: 'mate', value: -2 }));
});

describe('formatScore', () => {
  it.each([
    [{ type: 'cp', value: 35 }, '+0.35'],
    [{ type: 'cp', value: -120 }, '-1.20'],
    [{ type: 'cp', value: 0 }, '0.00'],
    [{ type: 'mate', value: 3 }, '#3'],
    [{ type: 'mate', value: -2 }, '-#2'],
  ] as const)('%j -> %s', (score, text) => expect(formatScore(score)).toBe(text));
});
