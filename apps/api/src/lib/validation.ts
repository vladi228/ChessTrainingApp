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

export const UpdateUserBody = z.object({ serverReview: z.boolean() });

/** Chess.com game links from the analysis board's game list. */
export const LookupBody = z.object({ urls: z.array(z.string().max(200)).max(200) });

export const GamesQuery = z.object({
  timeClass: z.enum(['bullet', 'blitz', 'rapid', 'daily']).optional(),
  color: z.enum(['white', 'black']).optional(),
  result: z.enum(['win', 'loss', 'draw']).optional(),
  analyzed: z.enum(['yes', 'no']).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(50),
});

const ScoreSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('cp'), value: z.number().int().min(-100_000).max(100_000) }),
  z.object({ type: z.literal('mate'), value: z.number().int().min(-500).max(500) }),
]);

export const SaveAnalysisBody = z.object({
  depth: z.number().int().min(1).max(99),
  engine: z.string().trim().min(1).max(100),
  /** One per position: start position, then after each ply. */
  evals: z
    .array(
      z.object({
        score: ScoreSchema,
        best: z
          .string()
          .regex(/^[a-h][1-8][a-h][1-8][qrbn]?$/)
          .nullable(),
        second: ScoreSchema.nullable().optional(),
      }),
    )
    .min(2)
    .max(2001),
});
