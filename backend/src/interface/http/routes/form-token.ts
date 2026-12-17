import type { FastifyPluginAsync } from 'fastify';
import type { FormTokenService } from '../../../application/ports/form-token.js';

export const formTokenRoutes = (formTokens: FormTokenService): FastifyPluginAsync => async (app) => {
  app.get('/api/form-token', { config: { rateLimit: { max: 30, timeWindow: 60_000 } } }, async () => ({ token: formTokens.issue() }));
};
