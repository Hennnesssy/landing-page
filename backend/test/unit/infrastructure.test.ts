import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig } from '../../src/infrastructure/config.js';
import { HmacFormTokenService } from '../../src/infrastructure/security/hmac-form-token.js';
import { TelegramRateLimiter, type Timer } from '../../src/infrastructure/telegram/rate-limiter.js';
import { FakeClock } from '../fakes/index.js';

export const validEnv = {
  NODE_ENV: 'test',
  SITE_ORIGIN: 'http://localhost:8080/',
  PUBLIC_BASE_URL: 'https://example.com',
  TELEGRAM_BOT_TOKEN: '123456:ABCDEFGHIJKLMNOPQRSTUVWXYZ_-abc',
  TELEGRAM_ADMIN_CHAT_IDS: '111, -222',
  TELEGRAM_ADMIN_USER_IDS: '42',
  TELEGRAM_WEBHOOK_SECRET: 'abcdefghijklmnop1234',
  TURNSTILE_SECRET_KEY: 'secret',
  FORM_TOKEN_SECRET: 'x'.repeat(32),
};

describe('config', () => {
  it('parses a valid environment and applies defaults', () => {
    const c = loadConfig(validEnv);
    expect(c.SITE_ORIGIN).toBe('http://localhost:8080');
    expect(c.TELEGRAM_ADMIN_CHAT_IDS).toEqual(['111', '-222']);
    expect(c.RATE_LIMIT_PER_IP_MAX).toBe(3);
    expect(c.LEAD_RETENTION_DAYS).toBe(90);
  });

  it('lists every problem by key without echoing secret values', () => {
    try {
      loadConfig({ ...validEnv, TELEGRAM_BOT_TOKEN: 'TOPSECRETVALUE', FORM_TOKEN_SECRET: 'short', TELEGRAM_ADMIN_CHAT_IDS: '' });
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(ConfigError);
      const msg = (e as ConfigError).message;
      expect(msg).toContain('TELEGRAM_BOT_TOKEN');
      expect(msg).toContain('FORM_TOKEN_SECRET');
      expect(msg).toContain('TELEGRAM_ADMIN_CHAT_IDS');
      expect(msg).not.toContain('TOPSECRETVALUE');
    }
  });

  it('requires https and a public URL in the right modes', () => {
    expect(() => loadConfig({ ...validEnv, PUBLIC_BASE_URL: undefined })).toThrow(/PUBLIC_BASE_URL/);
    expect(() => loadConfig({ ...validEnv, NODE_ENV: 'production' })).toThrow(/SITE_ORIGIN/);
    expect(() => loadConfig({ ...validEnv, PUBLIC_BASE_URL: undefined, TELEGRAM_MODE: 'polling' })).not.toThrow();
  });
});

describe('form token', () => {
  it('round-trips, and rejects tampering or another secret', () => {
    const clock = new FakeClock();
    const svc = new HmacFormTokenService('s'.repeat(32), clock);
    const token = svc.issue();
    expect(svc.verify(token)?.issuedAt).toEqual(clock.now());
    const [p, s] = token.split('.');
    expect(svc.verify(`${Buffer.from('1').toString('base64url')}.${s}`)).toBeNull();
    expect(svc.verify(`${p}.${s}x`)).toBeNull();
    expect(svc.verify('garbage')).toBeNull();
    expect(new HmacFormTokenService('o'.repeat(32), clock).verify(token)).toBeNull();
  });
});

describe('TelegramRateLimiter', () => {
  const fakeTimer = () => {
    let t = 1_000_000;
    const timer: Timer = { now: () => t, sleep: async (ms) => { t += ms; } };
    return { timer, get t() { return t; } };
  };

  it('spaces messages to the same private chat by 1 second', async () => {
    const f = fakeTimer();
    const l = new TelegramRateLimiter(f.timer);
    const start = f.t;
    await l.acquire('111'); await l.acquire('111'); await l.acquire('111');
    expect(f.t - start).toBeGreaterThanOrEqual(2000);
  });

  it('allows 20 per minute to a group, then waits', async () => {
    const f = fakeTimer();
    const l = new TelegramRateLimiter(f.timer, { globalPerSec: 1000, privatePerSec: 1, groupPerMin: 20 });
    const start = f.t;
    for (let i = 0; i < 20; i++) await l.acquire('-5');
    expect(f.t - start).toBe(0);
    await l.acquire('-5');
    expect(f.t - start).toBeGreaterThanOrEqual(60_000);
  });

  it('pause() blocks every chat until retry_after has passed', async () => {
    const f = fakeTimer();
    const l = new TelegramRateLimiter(f.timer);
    const start = f.t;
    l.pause(30);
    await l.acquire('999');
    expect(f.t - start).toBeGreaterThanOrEqual(30_000);
  });
});
