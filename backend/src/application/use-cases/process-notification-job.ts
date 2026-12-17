import { NotifierError } from '../../domain/errors.js';
import type { LeadRepository } from '../ports/lead-repository.js';
import type { Clock, Logger } from '../ports/misc.js';
import type { NotificationQueue } from '../ports/notification-queue.js';
import type { Notifier } from '../ports/notifier.js';

export interface RetryPolicy {
  maxAttempts: number;
  baseDelaySec: number;
  maxDelaySec: number;
  /** 0..1 — random fraction added to the delay. Injectable for tests. */
  jitter: () => number;
}

export const DEFAULT_RETRY_POLICY: Omit<RetryPolicy, 'maxAttempts'> = {
  baseDelaySec: 2,
  maxDelaySec: 600,
  jitter: () => Math.random() * 0.25,
};

/** Delay before attempt number `attempts` (1-based count of failures so far). */
export function backoffDelaySec(attempts: number, p: Pick<RetryPolicy, 'baseDelaySec' | 'maxDelaySec' | 'jitter'>): number {
  const raw = p.baseDelaySec * 2 ** (attempts - 1);
  return Math.min(p.maxDelaySec, raw * (1 + p.jitter()));
}

export type JobResult = 'idle' | 'sent' | 'retry' | 'failed';

export class ProcessNotificationJob {
  constructor(
    private readonly deps: {
      queue: NotificationQueue;
      leads: LeadRepository;
      notifier: Notifier;
      clock: Clock;
      logger: Logger;
      policy: RetryPolicy;
    },
  ) {}

  /** Handles at most one due job. The worker calls this in a loop. */
  async execute(): Promise<JobResult> {
    const { queue, leads, notifier, clock, logger, policy } = this.deps;
    const job = queue.nextDue(clock.now());
    if (!job) return 'idle';

    const attempts = job.attempts + 1;
    const lead = leads.findById(job.leadId);
    if (!lead) {
      queue.markFailed(job.id, attempts, 'LEAD_GONE', clock.now());
      return 'failed';
    }

    try {
      // Always render the lead's *current* state: edit the existing message, or send the first one.
      const messageId = queue.findMessageId(job.leadId, job.chatId);
      if (messageId) {
        try {
          await notifier.editLead(job.chatId, messageId, lead);
        } catch (e) {
          if (!(e instanceof NotifierError && e.opts.notModified)) throw e;
        }
      } else {
        const sent = await notifier.sendLead(job.chatId, lead);
        queue.saveMessageId(job.leadId, job.chatId, sent.messageId);
      }
      queue.markSent(job.id, clock.now());
      return 'sent';
    } catch (e) {
      const err = e instanceof NotifierError ? e : new NotifierError('Unexpected notifier failure', { retryable: true, errorCode: 'UNEXPECTED' });
      const errorCode = err.opts.errorCode ?? err.code;

      if (!err.retryable || attempts >= policy.maxAttempts) {
        queue.markFailed(job.id, attempts, errorCode, clock.now());
        logger.error({ jobId: job.id, leadId: job.leadId, attempts, errorCode }, 'notification failed permanently');
        return 'failed';
      }

      const delaySec = err.retryAfterSec !== undefined ? err.retryAfterSec + 1 : backoffDelaySec(attempts, policy);
      queue.markRetry(job.id, attempts, new Date(clock.now().getTime() + delaySec * 1000), errorCode);
      logger.warn({ jobId: job.id, leadId: job.leadId, attempts, delaySec, errorCode }, 'notification will be retried');
      return 'retry';
    }
  }
}
