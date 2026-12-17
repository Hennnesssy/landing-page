import { describe, expect, it } from 'vitest';
import { Lead } from '../../src/domain/lead.js';
import { Phone } from '../../src/domain/value-objects/phone.js';
import { PurgeOldLeads } from '../../src/application/use-cases/purge-old-leads.js';
import { FakeClock, InMemoryLeadRepository, nullLogger } from '../fakes/index.js';

describe('PurgeOldLeads', () => {
  it('deletes only leads older than the retention period', () => {
    const clock = new FakeClock(new Date('2026-06-01T00:00:00Z'));
    const leads = new InMemoryLeadRepository();
    const mk = (id: string, daysAgo: number) =>
      leads.save(Lead.create({ id, name: 'A', phone: Phone.create('+12025550123'), telegramUsername: null, preferredTime: 'any', message: null, now: new Date(clock.now().getTime() - daysAgo * 86_400_000) }));
    mk('old', 100); mk('edge', 91); mk('recent', 89); mk('new', 1);

    const deleted = new PurgeOldLeads({ leads, clock, logger: nullLogger, retentionDays: 90 }).execute();

    expect(deleted).toBe(2);
    expect([...leads.items.keys()].sort()).toEqual(['new', 'recent']);
  });
});
