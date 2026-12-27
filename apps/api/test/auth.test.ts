import { describe, expect, it } from 'vitest';
import { createInvite } from '../src/auth/invites';
import { cookieFrom, nextIp, ORIGIN, registerUser, useTestApp } from './helpers';

const PASSWORD = 'correct horse battery';

describe('auth', () => {
  const ctx = useTestApp();
  const post = (url: string, payload: unknown, cookie?: string) =>
    ctx.app.inject({ method: 'POST', url, remoteAddress: nextIp(), payload: payload as object, headers: { origin: ORIGIN, ...(cookie ? { cookie } : {}) } });
  const me = (cookie?: string) => ctx.app.inject({ method: 'GET', url: '/api/auth/me', headers: cookie ? { cookie } : {} });

  it('registers with an invite and is logged in right away', async () => {
    const invite = await createInvite(ctx.db, {});
    const res = await post('/api/auth/register', { code: invite.code.toLowerCase(), username: 'Magnus', password: PASSWORD });
    expect(res.statusCode).toBe(201);
    expect(res.json().user).toMatchObject({ username: 'magnus', isAdmin: false, language: 'en' });

    const cookie = res.cookies.find((c) => c.name === 'chess_session')!;
    expect(cookie.httpOnly).toBe(true);
    expect(cookie.sameSite).toBe('Lax');
    expect((await me(cookieFrom(res))).json().user.username).toBe('magnus');
  });

  it('stores the sign-up language', async () => {
    const invite = await createInvite(ctx.db, {});
    const res = await post('/api/auth/register', { code: invite.code, username: 'ivan', password: PASSWORD, language: 'ru' });
    expect(res.json().user.language).toBe('ru');
  });

  it('admin invites create admins', async () => {
    const cookie = await registerUser(ctx, 'boss', { admin: true });
    expect((await me(cookie)).json().user.isAdmin).toBe(true);
  });

  it('rejects used, unknown and expired invites', async () => {
    const invite = await createInvite(ctx.db, {});
    expect((await post('/api/auth/register', { code: invite.code, username: 'first', password: PASSWORD })).statusCode).toBe(201);
    const reused = await post('/api/auth/register', { code: invite.code, username: 'second', password: PASSWORD });
    expect(reused.statusCode).toBe(400);
    expect(reused.json().error).toBe('invalid_invite');

    expect((await post('/api/auth/register', { code: 'AAAA-BBBB-CCCC', username: 'third', password: PASSWORD })).json().error).toBe(
      'invalid_invite',
    );

    const expired = await createInvite(ctx.db, { days: -1 });
    expect((await post('/api/auth/register', { code: expired.code, username: 'fourth', password: PASSWORD })).json().error).toBe(
      'invalid_invite',
    );
  });

  it('rejects taken usernames without using up the invite', async () => {
    await registerUser(ctx, 'taken');
    const invite = await createInvite(ctx.db, {});
    const res = await post('/api/auth/register', { code: invite.code, username: 'TAKEN', password: PASSWORD });
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toBe('username_taken');
    expect((await post('/api/auth/register', { code: invite.code, username: 'other', password: PASSWORD })).statusCode).toBe(201);
  });

  it('validates username and password', async () => {
    const invite = await createInvite(ctx.db, {});
    expect((await post('/api/auth/register', { code: invite.code, username: 'a b', password: PASSWORD })).statusCode).toBe(400);
    expect((await post('/api/auth/register', { code: invite.code, username: 'shortpw', password: 'short' })).statusCode).toBe(400);
  });

  it('logs in and out', async () => {
    await registerUser(ctx, 'hikaru');
    const bad = await post('/api/auth/login', { username: 'hikaru', password: 'wrong password!' });
    expect(bad.statusCode).toBe(401);
    expect(bad.json().error).toBe('invalid_credentials');
    expect((await post('/api/auth/login', { username: 'nobody', password: PASSWORD })).json().error).toBe('invalid_credentials');

    const ok = await post('/api/auth/login', { username: 'Hikaru', password: PASSWORD });
    expect(ok.statusCode).toBe(200);
    const cookie = cookieFrom(ok);
    expect((await me(cookie)).json().user.username).toBe('hikaru');

    expect((await post('/api/auth/logout', {}, cookie)).statusCode).toBe(204);
    expect((await me(cookie)).json().user).toBeNull();
  });

  it('rejects requests from other origins', async () => {
    const res = await ctx.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: { origin: 'https://evil.example' },
      payload: { username: 'x', password: 'y' },
    });
    expect(res.statusCode).toBe(403);
    expect(res.json().error).toBe('bad_origin');
  });

  it('rejects text/plain bodies', async () => {
    const res = await ctx.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: { origin: ORIGIN, 'content-type': 'text/plain' },
      payload: 'username=x&password=y',
    });
    expect(res.statusCode).toBe(415);
  });

  it('rate limits login attempts', async () => {
    const codes: number[] = [];
    for (let i = 0; i < 12; i++) {
      const res = await ctx.app.inject({
        method: 'POST',
        url: '/api/auth/login',
        headers: { origin: ORIGIN },
        remoteAddress: '10.9.9.9',
        payload: { username: 'nobody', password: 'whatever' },
      });
      codes.push(res.statusCode);
    }
    expect(codes.slice(0, 10).every((c) => c === 401)).toBe(true);
    expect(codes.at(-1)).toBe(429);
  });
});
