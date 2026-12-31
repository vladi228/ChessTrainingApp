import { and, eq, gt, isNull } from 'drizzle-orm';
import type { FastifyPluginAsync } from 'fastify';
import { normalizeInviteCode } from '../auth/invites';
import { hashPassword, verifyDummy, verifyPassword } from '../auth/password';
import { createSession, deleteSession } from '../auth/session';
import { invites, users } from '../db/schema';
import { ApiError, isUniqueViolation } from '../lib/errors';
import { toPublicUser } from '../lib/serialize';
import { LoginBody, RegisterBody } from '../lib/validation';

// Per client IP. Generous enough for typos, slow enough to stop password guessing.
const authRateLimit = { rateLimit: { max: 10, timeWindow: '15 minutes' } };

export const authRoutes: FastifyPluginAsync = async (app) => {
  const { db } = app;

  app.get('/me', async (req) => ({ user: req.user ? toPublicUser(req.user) : null }));

  app.post('/login', { config: authRateLimit }, async (req, reply) => {
    const body = LoginBody.parse(req.body);
    const [user] = await db.select().from(users).where(eq(users.username, body.username)).limit(1);
    const ok = user ? await verifyPassword(user.passwordHash, body.password) : await verifyDummy(body.password);
    if (!user || !ok) throw new ApiError(401, 'invalid_credentials');

    const session = await createSession(db, user.id, req.headers['user-agent']);
    app.setSessionCookie(reply, session.token, session.expiresAt);
    return { user: toPublicUser(user) };
  });

  app.post('/register', { config: authRateLimit }, async (req, reply) => {
    const body = RegisterBody.parse(req.body);
    const code = normalizeInviteCode(body.code);
    const passwordHash = await hashPassword(body.password);

    const user = await db.transaction(async (tx) => {
      // Lock the invite row so two people can't use the same code at the same time.
      const [invite] = await tx
        .select()
        .from(invites)
        .where(and(eq(invites.code, code), isNull(invites.usedAt), gt(invites.expiresAt, new Date())))
        .for('update')
        .limit(1);
      if (!invite) throw new ApiError(400, 'invalid_invite');

      let created;
      try {
        [created] = await tx
          .insert(users)
          .values({ username: body.username, passwordHash, isAdmin: invite.makesAdmin, serverReview: invite.makesAdmin, language: body.language })
          .returning();
      } catch (err) {
        if (isUniqueViolation(err)) throw new ApiError(409, 'username_taken');
        throw err;
      }
      await tx.update(invites).set({ usedBy: created!.id, usedAt: new Date() }).where(eq(invites.id, invite.id));
      return created!;
    });

    const session = await createSession(db, user.id, req.headers['user-agent']);
    app.setSessionCookie(reply, session.token, session.expiresAt);
    return reply.status(201).send({ user: toPublicUser(user) });
  });

  app.post('/logout', async (req, reply) => {
    if (req.sessionToken) await deleteSession(db, req.sessionToken);
    app.clearSessionCookie(reply);
    return reply.status(204).send();
  });
};
