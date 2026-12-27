import { describe, expect, it } from 'vitest';
import { generateInviteCode, normalizeInviteCode } from './invites';

describe('invite codes', () => {
  it('have the XXXX-XXXX-XXXX format without ambiguous characters', () => {
    for (let i = 0; i < 50; i++) expect(generateInviteCode()).toMatch(/^[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}$/);
  });
  it('normalizes typed codes', () => {
    expect(normalizeInviteCode(' abcd efgh jkmn ')).toBe('ABCD-EFGH-JKMN');
    expect(normalizeInviteCode('abcd-efgh-jkmn')).toBe('ABCD-EFGH-JKMN');
  });
});
