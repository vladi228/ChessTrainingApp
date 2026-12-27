// Types and limits shared by the API and the web app.

export const USERNAME_MIN = 3;
export const USERNAME_MAX = 24;
/** Lowercase letters, digits, "_" and "-". Usernames are stored lowercase. */
export const USERNAME_PATTERN = /^[a-z0-9_-]+$/;
export const PASSWORD_MIN = 10;
export const PASSWORD_MAX = 200;
export const CHESSCOM_USERNAME_PATTERN = /^[A-Za-z0-9_-]{3,25}$/;

export const LANGUAGES = ['en', 'ru'] as const;
export type Language = (typeof LANGUAGES)[number];

export interface PublicUser {
  id: string;
  username: string;
  isAdmin: boolean;
  chesscomUsername: string | null;
  language: Language;
  createdAt: string;
}

export interface Invite {
  id: string;
  code: string;
  note: string | null;
  makesAdmin: boolean;
  createdAt: string;
  expiresAt: string;
  usedAt: string | null;
  usedBy: string | null;
}

export interface AdminUser {
  id: string;
  username: string;
  isAdmin: boolean;
  chesscomUsername: string | null;
  createdAt: string;
}

/** Machine-readable error codes; the web app translates them. */
export type ApiErrorCode =
  | 'invalid_input'
  | 'invalid_credentials'
  | 'invalid_invite'
  | 'username_taken'
  | 'wrong_password'
  | 'unauthorized'
  | 'forbidden'
  | 'not_found'
  | 'rate_limited'
  | 'bad_origin'
  | 'internal';

export interface ApiErrorBody {
  error: ApiErrorCode;
}
