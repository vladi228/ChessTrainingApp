import { z } from 'zod';

const flag = z.enum(['0', '1']).transform((v) => v === '1');

const EnvSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
    HOST: z.string().default('0.0.0.0'),
    PORT: z.coerce.number().int().default(3000),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),

    // Defaults match docker-compose.yml for local development.
    DB_HOST: z.string().default('localhost'),
    DB_PORT: z.coerce.number().int().default(54329),
    DB_NAME: z.string().default('chess'),
    DB_USER: z.string().default('chess'),
    DB_PASSWORD: z.string().optional(),

    /** Send the session cookie only over HTTPS. On in production (TLS ends at the ingress). */
    COOKIE_SECURE: flag.default(false),
    /** When set, requests that change data must come with this exact Origin header. */
    APP_ORIGIN: z.url().optional(),
    /** Behind the ingress: take the client IP from X-Forwarded-For (for rate limits and logs). */
    TRUST_PROXY: flag.default(false),
    /** Lichess personal API token (no scopes needed) for the opening explorer's Lichess database. */
    LICHESS_TOKEN: z.string().min(1).optional(),
    /**
     * The engine service (native Stockfish) that helps with game reviews: a host name whose DNS
     * answer lists every engine pod (Kubernetes headless service). Unset: reviews run in the browser only.
     */
    ENGINE_HOST: z.string().min(1).optional(),
    ENGINE_PORT: z.coerce.number().int().default(3100),
    /** Fetch new Chess.com games of every user with a Chess.com username this often (0: off). */
    AUTO_IMPORT_MINUTES: z.coerce.number().int().min(0).max(24 * 60).default(10),
    /**
     * Review rated games in the background on the engine service when nobody is using it
     * (of the users an admin turned it on for).
     */
    REVIEW_WORKER: flag.default(true),
    /** Depth of the background reviews (as the browser's review depth setting). */
    REVIEW_WORKER_DEPTH: z.coerce.number().int().min(8).max(24).default(18),
  })
  .refine((env) => env.NODE_ENV !== 'production' || env.DB_PASSWORD, {
    message: 'DB_PASSWORD is required in production',
    path: ['DB_PASSWORD'],
  });

export type Config = z.infer<typeof EnvSchema> & { DB_PASSWORD: string };

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = EnvSchema.safeParse(env);
  if (!parsed.success) {
    throw new Error(`Invalid configuration:\n${z.prettifyError(parsed.error)}`);
  }
  return { ...parsed.data, DB_PASSWORD: parsed.data.DB_PASSWORD ?? 'chess' };
}
