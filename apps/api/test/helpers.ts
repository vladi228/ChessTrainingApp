import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, beforeEach } from 'vitest';
import { type AppOptions, buildApp } from '../src/app';
import { createInvite } from '../src/auth/invites';
import type { Config } from '../src/config';
import { createDb, type Db } from '../src/db';
import { testConfig } from './env';

export const ORIGIN = 'https://chess.test';

// Each request gets its own client IP so the auth rate limit (per IP) doesn't trip across tests.
let ipCounter = 0;
export const nextIp = () => `10.0.${Math.floor(++ipCounter / 250)}.${(ipCounter % 250) + 1}`;

/** Starts the app against the test database; tables are emptied before each test. */
export function useTestApp(overrides: Partial<Config> = {}, options: Pick<AppOptions, 'chesscomFetch' | 'explorerFetch' | 'engineServers'> = {}) {
  const ctx = {} as { app: FastifyInstance; db: Db };
  let pool: ReturnType<typeof createDb>['pool'];

  beforeAll(async () => {
    const config = { ...testConfig(), APP_ORIGIN: ORIGIN, ...overrides };
    const created = createDb(config);
    pool = created.pool;
    ctx.db = created.db;
    ctx.app = await buildApp({
      config,
      db: created.db,
      pingDb: async () => void (await pool.query('select 1')),
      chesscomFetch: options.chesscomFetch ?? (async () => new Response('no network in tests', { status: 503 })),
      explorerFetch: options.explorerFetch ?? (async () => new Response('no network in tests', { status: 503 })),
      engineServers: options.engineServers ?? null,
    });
  });
  beforeEach(async () => {
    await pool.query('truncate users, sessions, invites cascade');
  });
  afterAll(async () => {
    await ctx.app?.close();
    await pool?.end();
  });
  return ctx;
}

export function cookieFrom(res: LightMyRequestResponse): string {
  const c = res.cookies.find((x) => x.name === 'chess_session');
  if (!c) throw new Error('no session cookie in response');
  return `chess_session=${c.value}`;
}

/** Creates an invite and registers a user with it; returns the user's session cookie. */
export async function registerUser(ctx: { app: FastifyInstance; db: Db }, username: string, opts: { admin?: boolean } = {}) {
  const invite = await createInvite(ctx.db, { makesAdmin: opts.admin });
  const res = await ctx.app.inject({
    method: 'POST',
    url: '/api/auth/register',
    headers: { origin: ORIGIN },
    remoteAddress: nextIp(),
    payload: { code: invite.code, username, password: 'correct horse battery' },
  });
  if (res.statusCode !== 201) throw new Error(`register failed: ${res.statusCode} ${res.body}`);
  return cookieFrom(res);
}
