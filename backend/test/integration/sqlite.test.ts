import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Lead } from '../../src/domain/lead.js';
import { Phone } from '../../src/domain/value-objects/phone.js';
import { TelegramUsername } from '../../src/domain/value-objects/telegram-username.js';
import { openDatabase, runMigrations, type DbHandle } from '../../src/infrastructure/db/client.js';
import { SqliteLeadRepository } from '../../src/infrastructure/db/sqlite-lead-repository.js';
import { SqliteNotificationQueue } from '../../src/infrastructure/db/sqlite-notification-queue.js';
import { SqliteUnitOfWork } from '../../src/infrastructure/db/sqlite-unit-of-work.js';

const folder = fileURLToPath(new URL('../../drizzle', import.meta.url));
const t0 = new Date('2026-01-01T12:00:00Z');
const mk = (id: string, over: Partial<{ phone: string; tg: string; now: Date }> = {}) =>
  Lead.create({
    id, name: 'Alex', phone: over.phone ? Phone.create(over.phone) : null,
    telegramUsername: over.tg ? TelegramUsername.create(over.tg) : null,
    preferredTime: 'any', message: "Robert'); DROP TABLE leads;--", now: over.now ?? t0,
  });

describe('SQLite adapters (real database, real migrations)', () => {
  let h: DbHandle, leads: SqliteLeadRepository, queue: SqliteNotificationQueue, uow: SqliteUnitOfWork;
  beforeEach(() => {
    h = openDatabase(':memory:');
    runMigrations(h.db, folder);
    leads = new SqliteLeadRepository(h.db);
    queue = new SqliteNotificationQueue(h.db);
    uow = new SqliteUnitOfWork(h.db);
  });
  afterEach(() => h.close());

  it('round-trips a lead (and stores hostile text verbatim, parameterized)', () => {
    leads.save(mk('a', { phone: '+12025550123', tg: '@neon_user' }));
    const l = leads.findById('a')!;
    expect(l.phone?.value).toBe('+12025550123');
    expect(l.telegramUsername?.value).toBe('neon_user');
    expect(l.message).toContain('DROP TABLE');
    expect(leads.findById('missing')).toBeNull();
  });

  it('upserts on save', () => {
    const l = mk('a', { phone: '+12025550123' });
    leads.save(l);
    l.take({ telegramUserId: '1', displayName: '@x' }, t0);
    leads.save(l);
    expect(leads.findById('a')).toMatchObject({ status: 'in_progress', handledBy: '@x' });
  });

  it('finds recent open leads by phone or username only', () => {
    leads.save(mk('a', { phone: '+12025550123', tg: '@neon_user' }));
    const since = new Date(t0.getTime() - 60_000);
    const byPhone = leads.findRecentOpenByContact({ phone: Phone.create('+12025550123'), telegramUsername: null }, since);
    const byTg = leads.findRecentOpenByContact({ phone: null, telegramUsername: TelegramUsername.create('NEON_USER') }, since);
    expect(byPhone?.id).toBe('a');
    expect(byTg?.id).toBe('a');
    expect(leads.findRecentOpenByContact({ phone: Phone.create('+12025550199'), telegramUsername: null }, since)).toBeNull();
    expect(leads.findRecentOpenByContact({ phone: Phone.create('+12025550123'), telegramUsername: null }, new Date(t0.getTime() + 1))).toBeNull();
  });

  it('retention delete cascades to jobs and message ids', () => {
    leads.save(mk('old', { phone: '+12025550123', now: new Date('2025-01-01') }));
    leads.save(mk('new', { phone: '+12025550124' }));
    queue.enqueue('old', ['1'], 'new', t0);
    queue.saveMessageId('old', '1', '77');
    expect(leads.deleteOlderThan(new Date('2025-06-01'))).toBe(1);
    expect(leads.findById('old')).toBeNull();
    expect(queue.nextDue(t0)).toBeNull();
    expect(queue.findMessageId('old', '1')).toBeNull();
    expect(leads.findById('new')).not.toBeNull();
  });

  it('queue: dedups pending jobs, orders by due time, tracks retries', () => {
    leads.save(mk('a', { phone: '+12025550123' }));
    queue.enqueue('a', ['1', '-2'], 'new', t0);
    queue.enqueue('a', ['1'], 'edit', t0); // already pending for chat 1 -> ignored
    const first = queue.nextDue(t0)!;
    expect(first).toMatchObject({ chatId: '1', kind: 'new', attempts: 0 });
    queue.markRetry(first.id, 1, new Date(t0.getTime() + 5000), 'TG_429');
    expect(queue.nextDue(t0)!.chatId).toBe('-2');
    const second = queue.nextDue(new Date(t0.getTime() + 5000))!;
    expect(second.chatId).toBe('-2'); // earlier due time wins
    queue.markSent(second.id, t0);
    expect(queue.nextDue(new Date(t0.getTime() + 5000))!.id).toBe(first.id);
    queue.markSent(first.id, t0);
    queue.enqueue('a', ['1'], 'edit', t0); // allowed again after the previous one was sent
    expect(h.sqlite.prepare('select count(*) c from notification_jobs').get()).toEqual({ c: 3 });
    queue.markFailed(first.id, 8, 'X', t0);
  });

  it('unit of work commits atomically and rolls back on error', () => {
    expect(() => uow.run(({ leads: l, queue: q }) => {
      l.save(mk('rolled', { phone: '+12025550123' }));
      q.enqueue('rolled', ['1'], 'new', t0);
      throw new Error('boom');
    })).toThrow('boom');
    expect(leads.findById('rolled')).toBeNull();
    expect(queue.nextDue(t0)).toBeNull();

    uow.run(({ leads: l, queue: q }) => { l.save(mk('kept', { phone: '+12025550123' })); q.enqueue('kept', ['1'], 'new', t0); });
    expect(leads.findById('kept')).not.toBeNull();
    expect(queue.nextDue(t0)).not.toBeNull();
  });
});
