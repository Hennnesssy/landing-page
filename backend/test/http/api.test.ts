import type { FastifyInstance } from 'fastify';
import { pino } from 'pino';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CreateLead } from '../../src/application/use-cases/create-lead.js';
import { UpdateLeadStatus } from '../../src/application/use-cases/update-lead-status.js';
import { buildServer } from '../../src/interface/http/server.js';
import { TelegramUpdateHandler } from '../../src/interface/telegram/update-handler.js';
import { Lead } from '../../src/domain/lead.js';
import { Phone } from '../../src/domain/value-objects/phone.js';
import { FakeCaptcha, FakeClock, FakeFormTokens, FakeNotifier, FakeUow, InMemoryLeadRepository, InMemoryQueue, SeqIds, nullLogger } from '../fakes/index.js';

const SECRET = 'webhook-secret-123456';

function setup(overrides: { createLead?: { execute: (...a: never[]) => Promise<unknown> }; perIpMax?: number } = {}) {
  const clock = new FakeClock(new Date(Date.now()));
  const leads = new InMemoryLeadRepository();
  const queue = new InMemoryQueue();
  const notifier = new FakeNotifier();
  const tokens = new FakeFormTokens(clock);
  const uow = new FakeUow({ leads, queue });
  const createLead = new CreateLead({
    uow, captcha: new FakeCaptcha(), formTokens: tokens, clock, ids: new SeqIds(), logger: nullLogger,
    config: { minFillSeconds: 3, maxTokenAgeSeconds: 7200, dedupWindowMinutes: 30, adminChatIds: ['111'], defaultPhoneRegion: 'US' },
  });
  const updateLeadStatus = new UpdateLeadStatus({ uow, clock, logger: nullLogger, adminUserIds: ['42'], adminChatIds: ['111'] });
  const telegramHandler = new TelegramUpdateHandler({ updateLeadStatus, notifier, logger: nullLogger });
  const build = () => buildServer({
    logger: pino({ level: 'silent' }),
    siteOrigin: 'https://club.example',
    trustProxy: 1,
    createLead: (overrides.createLead ?? createLead) as CreateLead,
    formTokens: tokens,
    telegramHandler,
    telegramWebhookSecret: SECRET,
    healthCheck: () => true,
    rateLimits: { perIpMax: overrides.perIpMax ?? 3, perIpWindowMs: 600_000, globalMax: 100, globalWindowMs: 3_600_000 },
  });
  const validBody = () => ({
    name: 'Alex', phone: '(202) 555-0123', preferredTime: 'evening', consent: true, website: '',
    formToken: `tok.${clock.now().getTime() - 5000}`, captchaToken: 'ok',
  });
  return { build, leads, queue, notifier, validBody, clock };
}

describe('HTTP API', () => {
  let app: FastifyInstance;
  afterEach(async () => { await app?.close(); });

  describe('POST /api/leads', () => {
    it('creates a lead and answers 201', async () => {
      const s = setup(); app = await s.build();
      const res = await app.inject({ method: 'POST', url: '/api/leads', payload: s.validBody() });
      expect(res.statusCode).toBe(201);
      expect(res.json()).toEqual({ id: expect.any(String) });
      expect(s.leads.items.size).toBe(1);
      expect(s.queue.jobs).toHaveLength(1);
      expect(res.headers['x-request-id']).toBeTruthy();
      expect(res.headers['cache-control']).toBe('no-store');
    });

    it('rejects unknown fields with the standard error shape', async () => {
      const s = setup(); app = await s.build();
      const res = await app.inject({ method: 'POST', url: '/api/leads', payload: { ...s.validBody(), isAdmin: true } });
      expect(res.statusCode).toBe(400);
      expect(res.json()).toEqual({ error: { code: 'VALIDATION_ERROR', message: 'Invalid request data', fields: { _: 'Unknown field in request' } } });
      expect(s.leads.items.size).toBe(0);
    });

    it('maps field errors (missing consent, short name, long message)', async () => {
      const s = setup(); app = await s.build();
      const res = await app.inject({ method: 'POST', url: '/api/leads', payload: { ...s.validBody(), name: 'A', consent: false, message: 'x'.repeat(1001) } });
      expect(res.statusCode).toBe(400);
      expect(Object.keys(res.json().error.fields).sort()).toEqual(['consent', 'message', 'name']);
    });

    it('returns domain validation errors with fields (bad phone)', async () => {
      const s = setup(); app = await s.build();
      const res = await app.inject({ method: 'POST', url: '/api/leads', payload: { ...s.validBody(), phone: '12' } });
      expect(res.statusCode).toBe(400);
      expect(res.json().error).toMatchObject({ code: 'VALIDATION_ERROR', fields: { phone: expect.any(String) } });
    });

    it('rejects oversized bodies with 413', async () => {
      const s = setup(); app = await s.build();
      const res = await app.inject({ method: 'POST', url: '/api/leads', payload: { ...s.validBody(), message: 'x'.repeat(9000) } });
      expect(res.statusCode).toBe(413);
      expect(res.json().error.code).toBe('PAYLOAD_TOO_LARGE');
    });

    it('rejects malformed JSON and wrong content types', async () => {
      const s = setup(); app = await s.build();
      const bad = await app.inject({ method: 'POST', url: '/api/leads', headers: { 'content-type': 'application/json' }, payload: '{nope' });
      expect(bad.statusCode).toBe(400);
      const wrong = await app.inject({ method: 'POST', url: '/api/leads', headers: { 'content-type': 'application/xml' }, payload: '<a/>' });
      expect(wrong.statusCode).toBe(415);
    });

    it('rate-limits per IP: the 4th request gets 429 with Retry-After', async () => {
      const s = setup(); app = await s.build();
      for (let i = 0; i < 3; i++) {
        const ok = await app.inject({ method: 'POST', url: '/api/leads', payload: { ...s.validBody(), phone: `(202) 555-01${20 + i}` } });
        expect(ok.statusCode).toBe(201);
      }
      const res = await app.inject({ method: 'POST', url: '/api/leads', payload: s.validBody() });
      expect(res.statusCode).toBe(429);
      expect(Number(res.headers['retry-after'])).toBeGreaterThan(0);
      expect(res.json()).toMatchObject({ error: { code: 'RATE_LIMITED' } });
      // a different client IP (via the trusted proxy header) is unaffected
      const other = await app.inject({ method: 'POST', url: '/api/leads', headers: { 'x-forwarded-for': '9.9.9.9' }, payload: { ...s.validBody(), phone: '(202) 555-0199' } });
      expect(other.statusCode).toBe(201);
    });

    it('never leaks stack traces or internals on unexpected errors', async () => {
      const s = setup({ createLead: { execute: async () => { throw new Error('db exploded at /app/src/secret.ts:12'); } } });
      app = await s.build();
      const res = await app.inject({ method: 'POST', url: '/api/leads', payload: s.validBody() });
      expect(res.statusCode).toBe(500);
      expect(res.json()).toEqual({ error: { code: 'INTERNAL_ERROR', message: expect.any(String) } });
      expect(res.body).not.toMatch(/secret\.ts|exploded|stack|at /);
    });
  });

  describe('misc routes', () => {
    it('health, form token, 404 shape', async () => {
      const s = setup(); app = await s.build();
      expect((await app.inject('/api/health')).json()).toEqual({ status: 'ok' });
      expect((await app.inject('/api/form-token')).json().token).toMatch(/^tok\./);
      const nf = await app.inject('/api/nope');
      expect(nf.statusCode).toBe(404);
      expect(nf.json()).toEqual({ error: { code: 'NOT_FOUND', message: 'Not found' } });
    });

    it('sets security headers and only allows the site origin via CORS', async () => {
      const s = setup(); app = await s.build();
      const ok = await app.inject({ method: 'GET', url: '/api/health', headers: { origin: 'https://club.example' } });
      expect(ok.headers['access-control-allow-origin']).toBe('https://club.example');
      expect(ok.headers['x-content-type-options']).toBe('nosniff');
      expect(ok.headers['content-security-policy']).toContain("default-src 'none'");
      const evil = await app.inject({ method: 'GET', url: '/api/health', headers: { origin: 'https://evil.example' } });
      expect(evil.headers['access-control-allow-origin']).toBeUndefined();
    });

    it('ignores a malicious x-request-id', async () => {
      const s = setup(); app = await s.build();
      const res = await app.inject({ method: 'GET', url: '/api/health', headers: { 'x-request-id': 'bad id\r\n<script>' } });
      expect(res.headers['x-request-id']).not.toContain('<');
    });
  });

  describe('POST /api/telegram/webhook', () => {
    const callback = (leadId: string, action: 'take' | 'done', userId = 42) => ({
      update_id: 1,
      callback_query: { id: 'cb1', from: { id: userId, username: 'boss' }, data: `${action}:${leadId}` },
    });
    const seed = (s: ReturnType<typeof setup>) => {
      const l = Lead.create({ id: '11111111-1111-4111-8111-111111111111', name: 'A', phone: Phone.create('+12025550123'), telegramUsername: null, preferredTime: 'any', message: null, now: s.clock.now() });
      s.leads.save(l);
      return l.id;
    };

    it('rejects requests without or with a wrong secret token', async () => {
      const s = setup(); app = await s.build();
      const none = await app.inject({ method: 'POST', url: '/api/telegram/webhook', payload: { update_id: 1 } });
      expect(none.statusCode).toBe(401);
      const wrong = await app.inject({ method: 'POST', url: '/api/telegram/webhook', headers: { 'x-telegram-bot-api-secret-token': 'nope' }, payload: { update_id: 1 } });
      expect(wrong.statusCode).toBe(401);
    });

    it('applies the status change for an allow-listed admin and answers the callback', async () => {
      const s = setup(); app = await s.build();
      const id = seed(s);
      const res = await app.inject({ method: 'POST', url: '/api/telegram/webhook', headers: { 'x-telegram-bot-api-secret-token': SECRET }, payload: callback(id, 'take') });
      expect(res.statusCode).toBe(200);
      expect(s.leads.findById(id)).toMatchObject({ status: 'in_progress', handledBy: '@boss' });
      expect(s.queue.jobs.at(-1)).toMatchObject({ kind: 'edit', chatId: '111' });
      expect(s.notifier.answers[0]!.text).toContain('took');
    });

    it('ignores button presses from users that are not allow-listed', async () => {
      const s = setup(); app = await s.build();
      const id = seed(s);
      const res = await app.inject({ method: 'POST', url: '/api/telegram/webhook', headers: { 'x-telegram-bot-api-secret-token': SECRET }, payload: callback(id, 'take', 666) });
      expect(res.statusCode).toBe(200);
      expect(s.leads.findById(id)!.status).toBe('new');
      expect(s.notifier.answers[0]!.text).toContain('not allowed');
    });

    it('survives garbage updates', async () => {
      const s = setup(); app = await s.build();
      const res = await app.inject({ method: 'POST', url: '/api/telegram/webhook', headers: { 'x-telegram-bot-api-secret-token': SECRET }, payload: { callback_query: { data: 'take:../../etc/passwd' } } });
      expect(res.statusCode).toBe(200);
      expect(s.notifier.answers).toHaveLength(0);
    });
  });
});
