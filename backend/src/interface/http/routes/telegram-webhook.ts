import { createHash, timingSafeEqual } from 'node:crypto';
import type { FastifyPluginAsync } from 'fastify';
import { UnauthorizedError } from '../../../domain/errors.js';
import type { TelegramUpdateHandler } from '../../telegram/update-handler.js';

const digest = (s: string) => createHash('sha256').update(s).digest();

export const telegramWebhookRoutes = (deps: { secret: string; handler: TelegramUpdateHandler }): FastifyPluginAsync => async (app) => {
  const expected = digest(deps.secret);

  app.post('/api/telegram/webhook', { bodyLimit: 65_536, config: { rateLimit: false } }, async (req, reply) => {
    const given = req.headers['x-telegram-bot-api-secret-token'];
    if (typeof given !== 'string' || !timingSafeEqual(digest(given), expected)) throw new UnauthorizedError('Invalid secret token');

    await deps.handler.handle(req.body); // never throws; always 200 so Telegram doesn't redeliver
    return reply.status(200).send({ ok: true });
  });
};
