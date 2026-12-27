import {
  CHESSCOM_USERNAME_PATTERN,
  LANGUAGES,
  PASSWORD_MAX,
  PASSWORD_MIN,
  USERNAME_MAX,
  USERNAME_MIN,
  USERNAME_PATTERN,
} from '@chess/shared';
import { z } from 'zod';

export const username = z
  .string()
  .trim()
  .toLowerCase()
  .min(USERNAME_MIN)
  .max(USERNAME_MAX)
  .regex(USERNAME_PATTERN);

export const password = z.string().min(PASSWORD_MIN).max(PASSWORD_MAX);

export const LoginBody = z.object({
  username: z.string().trim().toLowerCase().min(1).max(USERNAME_MAX),
  password: z.string().min(1).max(PASSWORD_MAX),
});

export const RegisterBody = z.object({
  code: z.string().min(1).max(40),
  username,
  password,
  /** The UI language at sign-up becomes the account's language. */
  language: z.enum(LANGUAGES).optional(),
});

export const UpdateMeBody = z
  .object({
    chesscomUsername: z
      .string()
      .trim()
      .transform((v) => v || null)
      .pipe(z.string().regex(CHESSCOM_USERNAME_PATTERN).nullable())
      .optional(),
    language: z.enum(LANGUAGES).optional(),
  })
  .strict();

export const ChangePasswordBody = z.object({
  currentPassword: z.string().min(1).max(PASSWORD_MAX),
  newPassword: password,
});

export const CreateInviteBody = z
  .object({
    note: z.string().trim().max(200).optional(),
    makesAdmin: z.boolean().optional(),
    days: z.number().int().min(1).max(90).optional(),
  })
  .strict();

export const IdParams = z.object({ id: z.uuid() });
