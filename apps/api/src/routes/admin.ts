import type { AdminUser, Invite } from '@chess/shared';
import { and, desc, eq, isNull } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { FastifyPluginAsync } from 'fastify';
import { requireAdmin } from '../app';
import { createInvite } from '../auth/invites';
import { invites, type InviteRow, type User, users } from '../db/schema';
import { ApiError } from '../lib/errors';
import { CreateInviteBody, IdParams, UpdateUserBody } from '../lib/validation';

const toInvite = (row: InviteRow, usedBy: string | null): Invite => ({
  id: row.id,
  code: row.code,
  note: row.note,
  makesAdmin: row.makesAdmin,
  createdAt: row.createdAt.toISOString(),
  expiresAt: row.expiresAt.toISOString(),
  usedAt: row.usedAt?.toISOString() ?? null,
  usedBy,
});

const toAdminUser = (u: User): AdminUser => ({
  id: u.id,
  username: u.username,
  isAdmin: u.isAdmin,
  chesscomUsername: u.chesscomUsername,
  serverReview: u.serverReview,
  createdAt: u.createdAt.toISOString(),
});

export const adminRoutes: FastifyPluginAsync = async (app) => {
  const { db } = app;

  app.addHook('preHandler', async (req) => {
    requireAdmin(req);
  });

  app.get('/invites', async () => {
    const usedByUser = alias(users, 'used_by_user');
    const rows = await db
      .select({ invite: invites, usedBy: usedByUser.username })
      .from(invites)
      .leftJoin(usedByUser, eq(usedByUser.id, invites.usedBy))
      .orderBy(desc(invites.createdAt));
    return { invites: rows.map((r) => toInvite(r.invite, r.usedBy)) };
  });

  app.post('/invites', async (req, reply) => {
    const body = CreateInviteBody.parse(req.body ?? {});
    const invite = await createInvite(db, { ...body, createdBy: req.user!.id });
    return reply.status(201).send({ invite: toInvite(invite, null) });
  });

  /** Only unused invites can be deleted; used ones stay as a record of who invited whom. */
  app.delete('/invites/:id', async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    const deleted = await db
      .delete(invites)
      .where(and(eq(invites.id, id), isNull(invites.usedAt)))
      .returning({ id: invites.id });
    if (deleted.length === 0) throw new ApiError(404, 'not_found');
    return reply.status(204).send();
  });

  app.get('/users', async () => {
    const rows = await db.select().from(users).orderBy(users.createdAt);
    return { users: rows.map(toAdminUser) };
  });

  /** Turns the server's background review of all of a user's rated games on or off. */
  app.patch('/users/:id', async (req) => {
    const { id } = IdParams.parse(req.params);
    const body = UpdateUserBody.parse(req.body);
    const [updated] = await db.update(users).set(body).where(eq(users.id, id)).returning();
    if (!updated) throw new ApiError(404, 'not_found');
    return { user: toAdminUser(updated) };
  });
};
