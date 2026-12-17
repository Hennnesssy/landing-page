import type { FastifyPluginAsync } from 'fastify';

export const healthRoutes = (check: () => boolean): FastifyPluginAsync => async (app) => {
  app.get('/api/health', { config: { rateLimit: false } }, async (_req, reply) => {
    let ok = false;
    try { ok = check(); } catch { ok = false; }
    return reply.status(ok ? 200 : 503).send(ok ? { status: 'ok' } : { error: { code: 'UNHEALTHY', message: 'Service unavailable' } });
  });
};
