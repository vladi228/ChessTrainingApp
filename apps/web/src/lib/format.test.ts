import { describe, expect, it } from 'vitest';
import { formatTimeControl } from './format';

describe('formatTimeControl', () => {
  it.each([
    ['180+2', '3+2'],
    ['600', '10+0'],
    ['30', '0.5+0'],
    ['1/86400', '1d'],
    ['1/259200', '3d'],
  ])('%s → %s', (tc, out) => expect(formatTimeControl(tc)).toBe(out));
});
