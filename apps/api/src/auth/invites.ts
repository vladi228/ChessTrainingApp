import { randomInt } from 'node:crypto';
import type { Db } from '../db';
import { invites } from '../db/schema';

// No 0/O, 1/I/L: codes get read out loud and typed by hand.
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const DAY_MS = 24 * 60 * 60 * 1000;

export function generateInviteCode(): string {
  const group = () => Array.from({ length: 4 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
  return `${group()}-${group()}-${group()}`;
}

/** Accept codes typed with lowercase letters, spaces or missing dashes. */
export function normalizeInviteCode(input: string): string {
  const raw = input.toUpperCase().replace(/[^0-9A-Z]/g, '');
  return raw.length === 12 ? `${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8)}` : raw;
}

export async function createInvite(
  db: Db,
  opts: { note?: string | null; makesAdmin?: boolean; days?: number; createdBy?: string | null },
) {
  const [invite] = await db
    .insert(invites)
    .values({
      code: generateInviteCode(),
      note: opts.note || null,
      makesAdmin: opts.makesAdmin ?? false,
      createdBy: opts.createdBy ?? null,
      expiresAt: new Date(Date.now() + (opts.days ?? 7) * DAY_MS),
    })
    .returning();
  return invite!;
}
