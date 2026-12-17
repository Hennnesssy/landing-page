import { beforeEach, describe, expect, it } from 'vitest';
import { NotifierError } from '../../src/domain/errors.js';
import { Lead } from '../../src/domain/lead.js';
import { Phone } from '../../src/domain/value-objects/phone.js';
import { backoffDelaySec, ProcessNotificationJob } from '../../src/application/use-cases/process-notification-job.js';
import { FakeClock, FakeNotifier, InMemoryLeadRepository, InMemoryQueue, nullLogger } from '../fakes/index.js';

const policy = { maxAttempts: 4, baseDelaySec: 2, maxDelaySec: 600, jitter: () => 0 };

describe('ProcessNotificationJob', () => {
  let clock: FakeClock, leads: InMemoryLeadRepository, queue: InMemoryQueue, notifier: FakeNotifier, useCase: ProcessNotificationJob;

  beforeEach(() => {
    clock = new FakeClock();
    leads = new InMemoryLeadRepository();
    queue = new InMemoryQueue();
    notifier = new FakeNotifier();
    useCase = new ProcessNotificationJob({ queue, leads, notifier, clock, logger: nullLogger, policy });
    leads.save(Lead.create({ id: 'l1', name: 'Alex', phone: Phone.create('+12025550123'), telegramUsername: null, preferredTime: 'any', message: null, now: clock.now() }));
    queue.enqueue('l1', ['111'], 'new', clock.now());
  });

  it('is idle when nothing is due', async () => {
    queue.jobs[0]!.status = 'sent';
    expect(await useCase.execute()).toBe('idle');
  });

  it('sends the message, stores its id and marks the job sent', async () => {
    expect(await useCase.execute()).toBe('sent');
    expect(notifier.sent).toEqual([{ chatId: '111', leadId: 'l1', status: 'new' }]);
    expect(queue.findMessageId('l1', '111')).toBe('101');
    expect(queue.jobs[0]!.status).toBe('sent');
  });

  it('edits the existing message when one was already sent', async () => {
    await useCase.execute();
    leads.findById('l1')!.take({ telegramUserId: '1', displayName: '@a' }, clock.now());
    const l = leads.findById('l1')!; l.take({ telegramUserId: '1', displayName: '@a' }, clock.now()); leads.save(l);
    queue.enqueue('l1', ['111'], 'edit', clock.now());
    await useCase.execute();
    expect(notifier.edited).toEqual([{ chatId: '111', messageId: '101', status: 'in_progress' }]);
    expect(notifier.sent).toHaveLength(1);
  });

  it('treats "message is not modified" as success', async () => {
    queue.saveMessageId('l1', '111', '50');
    notifier.failures.push(new NotifierError('nm', { retryable: false, notModified: true }));
    expect(await useCase.execute()).toBe('sent');
  });

  it('reschedules on Telegram 429 using retry_after (+1s)', async () => {
    notifier.failures.push(new NotifierError('429', { retryable: true, retryAfterSec: 30, errorCode: 'TG_429' }));
    expect(await useCase.execute()).toBe('retry');
    const job = queue.jobs[0]!;
    expect(job.attempts).toBe(1);
    expect(job.nextAttemptAt.getTime() - clock.now().getTime()).toBe(31_000);
    expect(queue.nextDue(clock.now())).toBeNull(); // not due yet
    clock.advance(31_000);
    expect(await useCase.execute()).toBe('sent');
  });

  it('backs off exponentially on retryable errors, capped at maxDelay', () => {
    const p = { baseDelaySec: 2, maxDelaySec: 600, jitter: () => 0 };
    expect([1, 2, 3, 4].map((n) => backoffDelaySec(n, p))).toEqual([2, 4, 8, 16]);
    expect(backoffDelaySec(20, p)).toBe(600);
    expect(backoffDelaySec(1, { ...p, jitter: () => 0.25 })).toBe(2.5);
  });

  it('applies growing delays across consecutive failures', async () => {
    const delays: number[] = [];
    for (let i = 0; i < 3; i++) {
      notifier.failures.push(new NotifierError('boom', { retryable: true }));
      const before = clock.now().getTime();
      await useCase.execute();
      delays.push((queue.jobs[0]!.nextAttemptAt.getTime() - before) / 1000);
      clock.advance(delays.at(-1)! * 1000);
    }
    expect(delays).toEqual([2, 4, 8]);
  });

  it('gives up after the max number of attempts', async () => {
    for (let i = 0; i < 4; i++) {
      notifier.failures.push(new NotifierError('boom', { retryable: true, errorCode: 'TG_502' }));
      await useCase.execute();
      clock.advance(60_000);
    }
    expect(queue.jobs[0]).toMatchObject({ status: 'failed', attempts: 4, lastErrorCode: 'TG_502' });
    expect(await useCase.execute()).toBe('idle');
  });

  it('fails immediately on non-retryable errors (e.g. bot blocked)', async () => {
    notifier.failures.push(new NotifierError('forbidden', { retryable: false, errorCode: 'TG_403' }));
    expect(await useCase.execute()).toBe('failed');
    expect(queue.jobs[0]).toMatchObject({ status: 'failed', attempts: 1 });
  });

  it('drops jobs whose lead no longer exists (purged)', async () => {
    leads.items.clear();
    expect(await useCase.execute()).toBe('failed');
    expect(notifier.sent).toHaveLength(0);
  });
});
