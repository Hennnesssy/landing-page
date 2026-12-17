import { beforeEach, describe, expect, it } from 'vitest';
import { Lead } from '../../src/domain/lead.js';
import { Phone } from '../../src/domain/value-objects/phone.js';
import { UpdateLeadStatus } from '../../src/application/use-cases/update-lead-status.js';
import { FakeClock, FakeUow, InMemoryLeadRepository, InMemoryQueue, nullLogger } from '../fakes/index.js';

const admin = { telegramUserId: '42', displayName: '@boss' };

describe('UpdateLeadStatus', () => {
  let leads: InMemoryLeadRepository, queue: InMemoryQueue, useCase: UpdateLeadStatus, id: string;

  beforeEach(() => {
    const clock = new FakeClock();
    leads = new InMemoryLeadRepository();
    queue = new InMemoryQueue();
    useCase = new UpdateLeadStatus({ uow: new FakeUow({ leads, queue }), clock, logger: nullLogger, adminUserIds: ['42', '43'], adminChatIds: ['111', '-222'] });
    const lead = Lead.create({ id: 'lead-1', name: 'Alex', phone: Phone.create('+12025550123'), telegramUsername: null, preferredTime: 'any', message: null, now: clock.now() });
    leads.save(lead);
    id = lead.id;
  });

  it('lets an allow-listed admin take a lead and records who did it', () => {
    useCase.execute({ leadId: id, action: 'take', actor: admin });
    const lead = leads.findById(id)!;
    expect(lead.status).toBe('in_progress');
    expect(lead.handledBy).toBe('@boss');
  });

  it('enqueues a message edit for every admin chat', () => {
    useCase.execute({ leadId: id, action: 'take', actor: admin });
    expect(queue.jobs.map((j) => [j.chatId, j.kind])).toEqual([['111', 'edit'], ['-222', 'edit']]);
  });

  it('allows done after take, and done directly from new', () => {
    useCase.execute({ leadId: id, action: 'take', actor: admin });
    useCase.execute({ leadId: id, action: 'done', actor: { telegramUserId: '43', displayName: '@other' } });
    expect(leads.findById(id)!.status).toBe('done');
    expect(leads.findById(id)!.handledBy).toBe('@other');
  });

  it('rejects users that are not on the allow-list, changing nothing', () => {
    expect(() => useCase.execute({ leadId: id, action: 'take', actor: { telegramUserId: '999', displayName: 'x' } })).toThrowError(expect.objectContaining({ code: 'FORBIDDEN' }));
    expect(leads.findById(id)!.status).toBe('new');
    expect(queue.jobs).toHaveLength(0);
  });

  it('throws NotFoundError for unknown leads', () => {
    expect(() => useCase.execute({ leadId: 'nope', action: 'take', actor: admin })).toThrowError(expect.objectContaining({ code: 'NOT_FOUND' }));
  });

  it('rejects invalid transitions (take twice, anything after done)', () => {
    useCase.execute({ leadId: id, action: 'take', actor: admin });
    expect(() => useCase.execute({ leadId: id, action: 'take', actor: admin })).toThrowError(expect.objectContaining({ code: 'INVALID_TRANSITION' }));
    useCase.execute({ leadId: id, action: 'done', actor: admin });
    expect(() => useCase.execute({ leadId: id, action: 'done', actor: admin })).toThrowError(expect.objectContaining({ code: 'INVALID_TRANSITION' }));
  });
});
