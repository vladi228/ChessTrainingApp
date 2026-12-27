import type { PublicUser } from '@chess/shared';
import type { User } from '../db/schema';

export function toPublicUser(u: User): PublicUser {
  return {
    id: u.id,
    username: u.username,
    isAdmin: u.isAdmin,
    chesscomUsername: u.chesscomUsername,
    language: u.language,
    createdAt: u.createdAt.toISOString(),
  };
}
