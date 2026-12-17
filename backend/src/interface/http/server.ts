import { randomUUID } from 'node:crypto';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import Fastify, { type FastifyBaseLogger, type FastifyInstance } from 'fastify';
import type { Logger as PinoLogger } from 'pino';
import type { FormTokenService } from '../../application/ports/form-token.js';
import type { CreateLead } from '../../application/use-cases/create-lead.js';
import { RateLimitError } from '../../domain/errors.js';
import type { TelegramUpdateHandler } from '../telegram/update-handler.js';
import { registerErrorHandling } from './error-handler.js';
import { createGlobalRateLimit } from './plugins/global-rate-limit.js';
import { formTokenRoutes } from './routes/form-token.js';
import { healthRoutes } from './routes/health.js';
import { leadRoutes } from './routes/leads.js';
import { telegramWebhookRoutes } from './routes/telegram-webhook.js';

export interface ServerDeps {
  logger: PinoLogger;
  siteOrigin: string;
  trustProxy: number;
  createLead: CreateLead;
  formTokens: FormTokenService;
  telegramHandler: TelegramUpdateHandler;
  telegramWebhookSecret: string;
  healthCheck: () => boolean;
  rateLimits: { perIpMax: number; perIpWindowMs: number; globalMax: number; globalWindowMs: number };
}

const REQ_ID = /^[A-Za-z0-9_-]{1,64}$/;

export async function buildServer(deps: ServerDeps): Promise<FastifyInstance> {
  const app = Fastify({
    loggerInstance: deps.logger as FastifyBaseLogger,
    trustProxy: (_addr: string, hop: number) => hop < deps.trustProxy, // trust the N nearest proxies
    bodyLimit: 8 * 1024,
    genReqId: (req) => {
      const h = req.headers['x-request-id'];
      return typeof h === 'string' && REQ_ID.test(h) ? h : randomUUID();
    },
  });

  registerErrorHandling(app);

  await app.register(helmet, {
    contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } },
  });
  await app.register(cors, {
    // Only the site's own origin is echoed back; any other Origin gets no CORS headers.
    origin: (origin, cb) => cb(null, origin === undefined || origin === deps.siteOrigin),
     methods: ['GET', 'POST', 'OPTIONS'], maxAge: 600 });
  await app.register(rateLimit, {
    global: false,
    errorResponseBuilder: (_req, ctx) => new RateLimitError(Math.ceil(ctx.ttl / 1000)) as unknown as object,
  });

  app.addHook('onSend', async (req, reply) => {
    reply.header('x-request-id', req.id);
    reply.header('cache-control', 'no-store');
  });

  const globalLimit = createGlobalRateLimit({ max: deps.rateLimits.globalMax, windowMs: deps.rateLimits.globalWindowMs });

  await app.register(healthRoutes(deps.healthCheck));
  await app.register(formTokenRoutes(deps.formTokens));
  await app.register(leadRoutes({
    createLead: deps.createLead,
    perIp: { max: deps.rateLimits.perIpMax, windowMs: deps.rateLimits.perIpWindowMs },
    globalLimit,
  }));
  await app.register(telegramWebhookRoutes({ secret: deps.telegramWebhookSecret, handler: deps.telegramHandler }));

  return app;
}
