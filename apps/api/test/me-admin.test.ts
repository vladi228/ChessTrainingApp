import { describe, expect, it } from 'vitest';
import { nextIp, ORIGIN, registerUser, useTestApp } from './helpers';

describe('settings', () => {
  const ctx = useTestApp();
  const req = (method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, cookie: string, payload?: object) =>
    ctx.app.inject({ method, url, payload, headers: { origin: ORIGIN, cookie } });

  it('updates chess.com username and language', async () => {
    const cookie = await registerUser(ctx, 'player');
    const res = await req('PATCH', '/api/me', cookie, { chesscomUsername: 'Some_Player', language: 'ru' });
    expect(res.statusCode).toBe(200);
    expect(res.json().user).toMatchObject({ chesscomUsername: 'Some_Player', language: 'ru' });

    expect((await req('PATCH', '/api/me', cookie, { chesscomUsername: '' })).json().user.chesscomUsername).toBeNull();
    expect((await req('PATCH', '/api/me', cookie, { language: 'de' })).statusCode).toBe(400);
    expect((await req('PATCH', '/api/me', cookie, { isAdmin: true })).statusCode).toBe(400);
  });

  it('requires login', async () => {
    const res = await ctx.app.inject({ method: 'PATCH', url: '/api/me', headers: { origin: ORIGIN }, payload: {} });
    expect(res.statusCode).toBe(401);
  });

  it('changes the password and logs out other sessions', async () => {
    const cookie = await registerUser(ctx, 'changer');
    const other = await ctx.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: { origin: ORIGIN },
      remoteAddress: nextIp(),
      payload: { username: 'changer', password: 'correct horse battery' },
    });
    const otherCookie = `chess_session=${other.cookies.find((c) => c.name === 'chess_session')!.value}`;

    const wrong = await req('POST', '/api/me/password', cookie, { currentPassword: 'nope', newPassword: 'a brand new password' });
    expect(wrong.json().error).toBe('wrong_password');

    const ok = await req('POST', '/api/me/password', cookie, {
      currentPassword: 'correct horse battery',
      newPassword: 'a brand new password',
    });
    expect(ok.statusCode).toBe(204);
    expect((await req('GET', '/api/auth/me', cookie)).json().user.username).toBe('changer');
    expect((await req('GET', '/api/auth/me', otherCookie)).json().user).toBeNull();
  });
});

describe('admin', () => {
  const ctx = useTestApp();
  const req = (method: 'GET' | 'POST' | 'DELETE', url: string, cookie: string, payload?: object) =>
    ctx.app.inject({ method, url, payload, headers: { origin: ORIGIN, cookie } });

  it('is admin-only', async () => {
    const cookie = await registerUser(ctx, 'normal');
    expect((await req('GET', '/api/admin/invites', cookie)).statusCode).toBe(403);
    expect((await req('GET', '/api/admin/users', cookie)).statusCode).toBe(403);
  });

  it('creates, lists and deletes invites', async () => {
    const admin = await registerUser(ctx, 'admin', { admin: true });
    const created = await req('POST', '/api/admin/invites', admin, { note: 'for Anna', days: 3 });
    expect(created.statusCode).toBe(201);
    const invite = created.json().invite;
    expect(invite.code).toMatch(/^[2-9A-Z]{4}-[2-9A-Z]{4}-[2-9A-Z]{4}$/);
    expect(invite.note).toBe('for Anna');

    // The invite used to register the admin is listed too, with its user.
    const list = (await req('GET', '/api/admin/invites', admin)).json().invites;
    expect(list).toHaveLength(2);
    expect(list.find((i: { usedBy: string | null }) => i.usedBy === 'admin')).toBeTruthy();

    expect((await req('DELETE', `/api/admin/invites/${invite.id}`, admin)).statusCode).toBe(204);
    const usedId = list.find((i: { usedBy: string | null }) => i.usedBy === 'admin').id;
    expect((await req('DELETE', `/api/admin/invites/${usedId}`, admin)).statusCode).toBe(404);
  });

  it('lists users', async () => {
    const admin = await registerUser(ctx, 'admin', { admin: true });
    await registerUser(ctx, 'friend');
    const users = (await req('GET', '/api/admin/users', admin)).json().users;
    expect(users.map((u: { username: string }) => u.username)).toEqual(['admin', 'friend']);
  });
});

describe('health', () => {
  const ctx = useTestApp();
  it('reports liveness and readiness', async () => {
    expect((await ctx.app.inject({ url: '/api/healthz' })).statusCode).toBe(200);
    expect((await ctx.app.inject({ url: '/api/readyz' })).statusCode).toBe(200);
    expect((await ctx.app.inject({ url: '/api/nope' })).json().error).toBe('not_found');
  });
});
