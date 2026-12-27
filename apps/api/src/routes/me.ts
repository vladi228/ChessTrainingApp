import { eq } from 'drizzle-orm';
import type { FastifyPluginAsync } from 'fastify';
import { requireUser } from '../app';
import { hashPassword, verifyPassword } from '../auth/password';
import { deleteUserSessions } from '../auth/session';
import { users } from '../db/schema';
import { ApiError } from '../lib/errors';
import { toPublicUser } from '../lib/serialize';
import { ChangePasswordBody, UpdateMeBody } from '../lib/validation';

export const meRoutes: FastifyPluginAsync = async (app) => {
  const { db } = app;

  app.patch('/', async (req) => {
    const user = requireUser(req);
    const body = UpdateMeBody.parse(req.body);
    if (Object.keys(body).length === 0) return { user: toPublicUser(user) };
    const [updated] = await db.update(users).set(body).where(eq(users.id, user.id)).returning();
    return { user: toPublicUser(updated!) };
  });

  app.post('/password', { config: { rateLimit: { max: 10, timeWindow: '15 minutes' } } }, async (req, reply) => {
    const user = requireUser(req);
    const body = ChangePasswordBody.parse(req.body);
    if (!(await verifyPassword(user.passwordHash, body.currentPassword))) throw new ApiError(400, 'wrong_password');
    await db
      .update(users)
      .set({ passwordHash: await hashPassword(body.newPassword) })
      .where(eq(users.id, user.id));
    // Log out other devices; this one stays logged in.
    await deleteUserSessions(db, user.id, req.sessionToken ?? undefined);
    return reply.status(204).send();
  });
};
