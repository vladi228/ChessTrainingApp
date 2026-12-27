import type { FastifyPluginAsync } from 'fastify';

/** /healthz never touches the database (liveness); /readyz does (readiness). */
export const healthRoutes: FastifyPluginAsync<{ pingDb: () => Promise<void> }> = async (app, { pingDb }) => {
  app.get('/healthz', async () => ({ ok: true }));
  app.get('/readyz', async (_req, reply) => {
    try {
      await pingDb();
      return { ok: true };
    } catch {
      return reply.status(503).send({ ok: false });
    }
  });
};
